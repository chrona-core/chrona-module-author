import { AuthorError, hash, name, integer, limitInputBytes, structuredInput, object, parseCheckout, parseGitSource, parseReceipt, parseSource, parseStage, parseSubmit, parseWorkspaceSubmitItem, parseTemplate, parseValidate, text, type MaterialItem, type Target } from "./contracts";
import { join } from "node:path";
import { buildGit } from "./build-git";
import type { GitItem } from "./contracts";
import { stagePackage } from "./distribution";
import type { SourceFiles } from "./files";
import { MATERIAL_LIMITS, SOURCE_LIMITS, digest, parseExport, parseImport } from "./material";
import { checkMaterial, validateSnapshot, validateWorkspace, type Check } from "./validate";
import { moduleTemplate } from "./template";
import { writeWorkspaceShims } from "./workspace-sdk";
export type AuthorContext = { self: { moduleId: string; hash: string }; files: SourceFiles; call(target: string, args: Record<string, unknown>, options?: { key?: string }): Promise<unknown> };
async function admit(context: AuthorContext, requestKey: string, target: { name: string; moduleId: string | null; expectedActiveHash: string | null }) {
  const { moduleId, hash } = context.self;
  const result = await context.call("modules.admit", { target, submitter: { moduleId, hash } }, { key: requestKey });
  if (!result || typeof result !== "object" || !("admissionId" in result) || typeof result.admissionId !== "string") {
    throw new AuthorError("failed", "Kernel did not return a material admission.");
  }
  return result as { admissionId: string; requestKey: string; target: typeof target; submitter: { moduleId: string; hash: string } };
}
export type AuthorCaller = { kind: string } | undefined;
function authorizeAuthorTool(caller: AuthorCaller) {
  if (caller?.kind !== "owner" && caller?.kind !== "module") throw new AuthorError("forbidden", "This author action requires a routed owner or application caller.");
}
function writeSource(context: AuthorContext, args: Record<string, unknown>) {
  object(args, ["path", "content"]);
  if (typeof args.content !== "string") throw new AuthorError("invalid", "Expected source text.");
  return context.files.write(text(args.path, 1000), args.content);
}
function parseAuthoringMaterial(value: unknown, to: string) {
  const selection = object(value, ["from", "source", "artifacts", "build"], ["from", "source", "build"]);
  return parseImport({ ...selection, to, artifacts: selection.artifacts ?? [] });
}
function requirePassingStageChecks(checks: Check[]) {
  const failed = checks.filter(check => !check.ok);
  if (failed.length) throw new AuthorError("invalid", failed.map(check => `${check.name}: ${check.detail} ${check.guidance}`).join("\n"));
}
class SubmissionValidationError extends AuthorError {
  constructor(readonly validation: Awaited<ReturnType<typeof validateSnapshot>>) {
    super("invalid", "Local material validation failed.");
  }
}
async function importSubmission(context: AuthorContext, item: MaterialItem, material: unknown) {
  try {
    return await context.files.import(parseAuthoringMaterial(material, item.dir), async files => {
      const validation = await validateSnapshot(files, { path: item.dir, runTests: false }, {
        expectedName: item.name, expectedMaterialDigest: item.materialDigest,
        installTypecheckDependencies: true, call: (tool, args) => context.call(tool, args),
      });
      if (!validation.ok) throw new SubmissionValidationError(validation);
    });
  } catch (error) {
    if (!(error instanceof SubmissionValidationError)) throw error;
    const { path, materialDigest, checks, diagnostics, tests } = error.validation;
    return { status: "validation_failed" as const, path, materialDigest, checks: checks.filter(check => !check.ok), diagnostics, tests };
  }
}
async function submissionTarget(context: AuthorContext, name: string): Promise<Target> {
  const result = await context.call("modules.list", { name, limit: 1 });
  if (!result || typeof result !== "object" || !("items" in result) || !Array.isArray(result.items)) {
    throw new AuthorError("failed", "Could not look up the application to submit.");
  }
  const current = result.items[0];
  if (current && current.name !== name) throw new AuthorError("failed", "Application lookup returned a different name.");
  return { name, moduleId: current ? text(current.id) : null,
    expectedActiveHash: current && current.activeHash !== null ? hash(current.activeHash) : null };
}
async function submitGit(context: AuthorContext, item: GitItem, key: string, request: { target: Target } | { admissionId: string }) {
  let repository = item.dir;
  if (!repository.startsWith("/")) {
    const target = "target" in request ? request.target : await submissionTarget(context, item.name);
    if (!target.moduleId || !target.expectedActiveHash) throw new AuthorError("invalid", "First import requires an absolute repository");
    const admission = "admissionId" in request ? request : await admit(context, digest(JSON.stringify(["source", key])), target);
    const source = await context.call("modules.source", { admissionId: admission.admissionId, format: "git",
      moduleId: target.moduleId, hash: target.expectedActiveHash }) as { repository: string };
    repository = source.repository;
  }
  return context.files.withGitImport({ ...item, dir: repository }, key, async (dir, repo) => {
    const { digest } = await buildGit(repo, item.commit, join(repo, "runtime"), context.call, item.intent.prepare?.web);
    return context.call("modules.submit", { ...request, item: { ...item, dir, runtime: { dir: dir + "/runtime", digest } } }, { key });
  });
}
async function waitForReceipt(context: AuthorContext, receipt: unknown, seconds: number, deadlineAt?: string) {
  const callBudget = deadlineAt ? Date.parse(deadlineAt) - Date.now() - 500 : Infinity;
  const budget = Math.min(seconds * 1000, callBudget);
  if (budget <= 0 || !receipt || typeof receipt !== "object" || !("receiptId" in receipt) || typeof receipt.receiptId !== "string") return receipt;
  const receiptId = receipt.receiptId;
  const until = performance.now() + budget;
  let latest: unknown = receipt;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<void>(resolve => { timer = setTimeout(resolve, budget); });
  try {
    while (latest && typeof latest === "object" && "state" in latest && latest.state === "submitted" && performance.now() < until) {
      const result = await Promise.race([
        context.call("modules.receipt", { receiptId }).then(value => ({ value })),
        expired,
      ]);
      if (!result) break;
      latest = result.value;
      if (latest && typeof latest === "object" && "state" in latest && latest.state === "submitted") {
        await Promise.race([Bun.sleep(500), expired]);
      }
    }
  } catch (error) {
    // Submission succeeded even if a follow-up read fails. Return its last known receipt.
    console.error(JSON.stringify({ component: "author", event: "receipt.lookup_failed", receiptId,
      error: error instanceof Error ? error.message : String(error) }));
  } finally {
    clearTimeout(timer);
  }
  return latest;
}
export async function authorTool(context: AuthorContext, id: string, args: Record<string, unknown>, caller: AuthorCaller, deadlineAt?: string): Promise<unknown> {
  authorizeAuthorTool(caller);
  switch (id) {
    case "template": {
      const input = parseTemplate(args);
      const template = moduleTemplate(input);
      if (!input.to) return template;
      const path = await context.files.writeTemplate(input.to, template.files);
      await writeWorkspaceShims(path, { uses: input.variant === "page" ? ["web.page-set"] : [], call: (target, callArgs) => context.call(target, callArgs) });
      return { kind: template.kind, name: template.name, path, files: template.files.map(({ path }) => ({ path })),
        next: template.next.map(step => step.replace("Write the returned files to the application workspace. ", "")) };
    }
    case "write": return writeSource(context, args);
    case "read": {
      object(args, ["path", "offset", "limit"], ["path"]);
      return context.files.read(text(args.path, 1000), integer(args.offset, 0, SOURCE_LIMITS.fileBytes), integer(args.limit, SOURCE_LIMITS.readCharacters, SOURCE_LIMITS.readCharacters));
    }
    case "list": {
      object(args, ["path"]);
      return context.files.list(args.path === "" ? "" : text(args.path, 1000));
    }
    case "import": return context.files.import(parseImport(structuredInput(args, MATERIAL_LIMITS.recordBytes)));
    case "export": {
      const input = parseExport(structuredInput(args));
      const exported = await context.files.export(input.path, input.to, input.overwrite);
      await writeWorkspaceShims(exported.to, { call: (target, callArgs) => context.call(target, callArgs) });
      return exported;
    }
    case "validate": {
      const { material, name: targetName, materialDigest, ...fields } = args;
      const input = parseValidate(fields);
      const call = (target: string, callArgs: Record<string, unknown>) => context.call(target, callArgs);
      if (material === undefined) {
        if (targetName !== undefined || materialDigest !== undefined) throw new AuthorError("invalid", "Supply material with name or materialDigest.");
        return validateWorkspace(context.files, input, { call });
      }
      limitInputBytes(args, MATERIAL_LIMITS.recordBytes);
      const expectedName = name(targetName);
      const expectedMaterialDigest = materialDigest === undefined ? undefined : hash(materialDigest);
      const files = await context.files.snapshotSelection(parseAuthoringMaterial(material, input.path));
      return validateSnapshot(files, { ...input, runTests: input.runTests ?? false }, {
        expectedName, expectedMaterialDigest, installTypecheckDependencies: true, call,
      });
    }
    case "stage": {
      const { material, requestKey, ...fields } = object(structuredInput(args, MATERIAL_LIMITS.recordBytes), ["name", "from", "to", "provenance", "material", "requestKey"], ["name", "from", "to", "provenance"]);
      const input = parseStage(fields);
      const admission = requestKey === undefined || requestKey === "" ? undefined
        : await admit(context, text(requestKey), { name: input.name, moduleId: null, expectedActiveHash: null });
      const imported = material === undefined ? undefined : await context.files.import(parseAuthoringMaterial(material, input.from),
        files => requirePassingStageChecks(checkMaterial(files, input.name).checks));
      const staged = await stagePackage(context.files, input, imported?.materialDigest);
      const proof = { name: staged.name, dir: staged.dir, materialDigest: staged.materialDigest, ...(admission ? { admission } : {}) };
      return { ...staged, ...(admission ? { admissionId: admission.admissionId, admission } : {}), receipt: proof };
    }
    case "checkout": {
      const { workspace, ...fields } = object(args, ["moduleId", "hash", "to", "workspace"], ["moduleId", "hash", "to"]);
      const input = parseCheckout(fields);
      if (input.to === "git" && workspace !== undefined) throw new AuthorError("invalid", "Omit workspace to open Git, or set to to sources/<workspace> for material export.");
      const destination = workspace === undefined ? undefined : parseExport({ path: input.to, to: workspace });
      const current = object(await context.call("modules.describe", { moduleId: input.moduleId }),
        ["id", "name", "description", "activeHash", "status"], ["id", "name", "activeHash"]);
      if (current.id !== input.moduleId || current.activeHash !== input.hash) throw new AuthorError("conflict", "The requested source version is no longer active.");
      const target = { name: name(current.name), moduleId: input.moduleId, expectedActiveHash: input.hash };
      const { admissionId } = await admit(context, digest(JSON.stringify(["checkout", target, input.to])), target);
      if (input.to === "git") return context.call("modules.source", { format: "git", moduleId: input.moduleId, hash: input.hash, admissionId });
      const baseline = await context.call("modules.source", { ...input, admissionId });
      if (!destination) return baseline;
      if (!baseline || typeof baseline !== "object" || !("materialDigest" in baseline) || typeof baseline.materialDigest !== "string") {
        throw new AuthorError("failed", "Source export did not return a material digest.");
      }
      const exported = await context.files.export(destination.path, destination.to, false, baseline.materialDigest);
      await writeWorkspaceShims(exported.to, { call: (target, callArgs) => context.call(target, callArgs) });
      return { ...baseline, workspace: exported.to };
    }
    case "source": {
      const { workspace, requestKey, name: targetName, ...fields } = object(structuredInput(args), ["admissionId", "moduleId", "hash", "to", "workspace", "requestKey", "name", "format"], ["moduleId", "hash"]);
      const hasAdmission = fields.admissionId !== undefined && fields.admissionId !== "";
      const source = { ...fields, admissionId: hasAdmission ? fields.admissionId : "pending" };
      const input = fields.format === "git" ? parseGitSource(source) : parseSource(source);
      if ("format" in input && workspace !== undefined) throw new AuthorError("invalid", "Open the returned Git repository or use a material export to copy to a workspace.");
      const admission = hasAdmission ? undefined : await admit(context, text(requestKey), { name: name(targetName), moduleId: input.moduleId, expectedActiveHash: input.hash });
      if (admission) input.admissionId = admission.admissionId;
      if ("format" in input) {
        const baseline = await context.call("modules.source", input);
        if (!admission) return baseline;
        if (!baseline || typeof baseline !== "object" || !("repository" in baseline) || typeof baseline.repository !== "string") {
          throw new AuthorError("failed", "Admitted source did not return a Git repository.");
        }
        return { ...baseline, admissionId: admission.admissionId, admission };
      }
      const destination = workspace === undefined ? undefined : parseExport({ path: input.to, to: workspace });
      const baseline = await context.call("modules.source", input);
      if (!destination && !admission) return baseline;
      if (!baseline || typeof baseline !== "object" || !("materialDigest" in baseline) || typeof baseline.materialDigest !== "string") {
        throw new AuthorError("failed", "Admitted source did not return a material digest.");
      }
      const exported = destination && await context.files.export(destination.path, destination.to, false, baseline.materialDigest);
      if (exported) await writeWorkspaceShims(exported.to, { call: (target, callArgs) => context.call(target, callArgs) });
      return { ...baseline, ...(admission ? { admissionId: admission.admissionId, admission } : {}), ...(exported ? { workspace: exported.to } : {}) };
    }
    case "submit": {
      limitInputBytes(args, MATERIAL_LIMITS.recordBytes);
      const { item: rawItem, material, requestKey, wait } = object(args, ["item", "material", "requestKey", "wait"], ["item"]);
      const seconds = integer(wait, 0, 60);
      const item = parseWorkspaceSubmitItem(rawItem);
      const explicitKey = requestKey === undefined ? undefined : text(requestKey);
      if ("commit" in item ? material !== undefined : material === undefined) throw new AuthorError("invalid", "Supply item.commit for Git or material for selected workspace files.");
      const target = await submissionTarget(context, item.name);
      if ("commit" in item) {
        const key = explicitKey ?? digest(JSON.stringify([target, item.commit, item.dir]));
        const receipt = await submitGit(context, item, key, { target });
        return seconds ? waitForReceipt(context, receipt, seconds, deadlineAt) : receipt;
      }
      const imported = await importSubmission(context, item, material);
      if ("status" in imported) return imported;
      const { materialDigest } = imported;
      const key = explicitKey ?? digest(JSON.stringify([target, materialDigest]));
      const receipt = await context.call("modules.submit", { target, item: { ...item, materialDigest } }, { key });
      return seconds ? waitForReceipt(context, receipt, seconds, deadlineAt) : receipt;
    }
    case "submit-admitted": {
      limitInputBytes(args, MATERIAL_LIMITS.recordBytes);
      const { material, ...fields } = object(args, ["admissionId", "requestKey", "item", "material"], ["admissionId", "requestKey", "item"]);
      const { requestKey, ...request } = parseSubmit(fields);
      const { item } = request;
      if ("commit" in item) {
        if (material !== undefined) throw new AuthorError("invalid", "Omit material when submitting a Git commit.");
        return submitGit(context, item, requestKey, { admissionId: request.admissionId });
      }
      if (material !== undefined) {
        const imported = await importSubmission(context, item, material);
        if ("status" in imported) return imported;
        item.materialDigest = imported.materialDigest;
      }
      return context.call("modules.submit", request, { key: requestKey });
    }
    case "receipt": {
      const input = parseReceipt(args);
      // Preserve pending, unknown, error and future receipt fields without retrying or inventing status.
      return context.call("modules.receipt", "admissionId" in input ? { admissionId: input.admissionId, key: input.requestKey } : input);
    }
    default: throw new AuthorError("invalid", "Unknown author tool.");
  }
}
