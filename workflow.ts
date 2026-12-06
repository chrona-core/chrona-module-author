import { AuthorError, hash, name, integer, limitInputBytes, structuredInput, object, parseCheckout, parseReceipt, parseSource, parseStage, parseSubmit, parseWorkspaceSubmitItem, parseTemplate, parseValidate, text, type Submit, type Target } from "./contracts";
import { stagePackage } from "./distribution";
import type { MaterialFile, SourceFiles } from "./files";
import { MATERIAL_LIMITS, SOURCE_LIMITS, digest, materialSummary, parseExport, parseImport } from "./material";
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
function requirePassingChecks(checks: Check[]) {
  const failed = checks.filter(check => !check.ok);
  if (failed.length) throw new AuthorError("invalid", JSON.stringify(failed));
}
async function importSubmission(context: AuthorContext, item: Submit["item"], material: unknown) {
  return context.files.import(parseAuthoringMaterial(material, item.dir), async files => {
    if (item.materialDigest && item.materialDigest !== materialSummary(files).materialDigest) {
      throw new AuthorError("conflict", "Submission material changed during preparation.");
    }
    const validation = await validateSnapshot(files, { path: item.dir, runTests: false }, {
      expectedName: item.name, installTypecheckDependencies: true, call: (tool, args) => context.call(tool, args),
    });
    requirePassingChecks(validation.checks);
  });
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
export async function authorTool(context: AuthorContext, id: string, args: Record<string, unknown>, caller: AuthorCaller): Promise<unknown> {
  authorizeAuthorTool(caller);
  switch (id) {
    case "template": {
      const input = parseTemplate(args);
      const template = moduleTemplate(input);
      if (!input.to) return template;
      const path = await context.files.writeTemplate(input.to, template.files);
      await writeWorkspaceShims(path, { call: (target, callArgs) => context.call(target, callArgs) });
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
    case "validate": return validateWorkspace(context.files, parseValidate(args), { call: (target, callArgs) => context.call(target, callArgs) });
    case "stage": {
      const { material, requestKey, ...fields } = object(structuredInput(args, MATERIAL_LIMITS.recordBytes), ["name", "from", "to", "provenance", "material", "requestKey"], ["name", "from", "to", "provenance"]);
      const input = parseStage(fields);
      const admission = requestKey === undefined || requestKey === "" ? undefined
        : await admit(context, text(requestKey), { name: input.name, moduleId: null, expectedActiveHash: null });
      const imported = material === undefined ? undefined : await context.files.import(parseAuthoringMaterial(material, input.from),
        files => requirePassingChecks(checkMaterial(files, input.name).checks));
      const staged = await stagePackage(context.files, input, imported?.materialDigest);
      const proof = { name: staged.name, dir: staged.dir, materialDigest: staged.materialDigest, ...(admission ? { admission } : {}) };
      return { ...staged, ...(admission ? { admissionId: admission.admissionId, admission } : {}), receipt: proof };
    }
    case "checkout": {
      const { workspace, ...fields } = object(args, ["moduleId", "hash", "to", "workspace"], ["moduleId", "hash", "to"]);
      const input = parseCheckout(fields);
      const destination = workspace === undefined ? undefined : parseExport({ path: input.to, to: workspace });
      const current = object(await context.call("modules.describe", { moduleId: input.moduleId }),
        ["id", "name", "description", "activeHash", "status"], ["id", "name", "activeHash"]);
      if (current.id !== input.moduleId || current.activeHash !== input.hash) throw new AuthorError("conflict", "The requested source version is no longer active.");
      const target = { name: name(current.name), moduleId: input.moduleId, expectedActiveHash: input.hash };
      const { admissionId } = await admit(context, digest(JSON.stringify(["checkout", target, input.to])), target);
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
      const { workspace, requestKey, name: targetName, ...fields } = object(structuredInput(args), ["admissionId", "moduleId", "hash", "to", "workspace", "requestKey", "name"], ["moduleId", "hash", "to"]);
      const input = parseSource({ ...fields, admissionId: fields.admissionId === "" ? "pending" : fields.admissionId ?? "pending" });
      const admission = fields.admissionId === undefined || fields.admissionId === "" ? await admit(context, text(requestKey), { name: name(targetName), moduleId: input.moduleId, expectedActiveHash: hash(input.hash) }) : undefined;
      if (admission) input.admissionId = admission.admissionId;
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
      const { item: rawItem, material, requestKey } = object(args, ["item", "material", "requestKey"], ["item", "material"]);
      const item = parseWorkspaceSubmitItem(rawItem);
      const explicitKey = requestKey === undefined ? undefined : text(requestKey);
      const target = await submissionTarget(context, item.name);
      const { materialDigest } = await importSubmission(context, item, material);
      const key = explicitKey ?? digest(JSON.stringify([target, materialDigest]));
      return context.call("modules.submit", { target, item: { ...item, materialDigest } }, { key });
    }
    case "submit-admitted": {
      limitInputBytes(args, MATERIAL_LIMITS.recordBytes);
      const { material, ...fields } = object(args, ["admissionId", "requestKey", "item", "material"], ["admissionId", "requestKey", "item"]);
      const { requestKey, ...request } = parseSubmit(fields);
      if (material !== undefined) {
        const { materialDigest } = await importSubmission(context, request.item, material);
        request.item.materialDigest = materialDigest;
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
