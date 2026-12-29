import { AuthorError, hash, name, integer, limitInputBytes, structuredInput, object, parseCheckout, parseGitSource, parseReceipt, parseSource, parseStage, parseTemplate, parseValidate, relative, text, workspaceDirectory } from "./contracts";
import { packageMaterial, stagePackage } from "./distribution";
import type { SourceFiles } from "./files";
import { MATERIAL_LIMITS, SOURCE_LIMITS, digest, materialSummary, parseExport, parseImport } from "./material";
import { checkMaterial, validateSnapshot, validateWorkspace, type Check } from "./validate";
import { moduleTemplate } from "./template";
import { writeWorkspaceShims } from "./workspace-sdk";
export type AuthorContext = { self: { moduleId: string; hash: string }; files: SourceFiles; call(target: string, args: Record<string, unknown>, options?: { key?: string }): Promise<unknown> };
async function admit(context: AuthorContext, requestKey: string, target: { name: string; moduleId: string; expectedActiveHash: string }) {
  const { moduleId, hash } = context.self;
  const result = await context.call("modules.admit", { target, submitter: { moduleId, hash } }, { key: requestKey });
  if (!result || typeof result !== "object" || !("admissionId" in result) || typeof result.admissionId !== "string") {
    throw new AuthorError("failed", "Kernel did not return a material admission.");
  }
  return result as { admissionId: string; requestKey: string; target: typeof target; submitter: { moduleId: string; hash: string } };
}
export type AuthorCaller = { kind: string; moduleId?: string } | undefined;
const reportOwner = (caller: AuthorCaller) => caller?.kind === "module" ? `module:${caller.moduleId}` : "owner";
function authorizeAuthorTool(caller: AuthorCaller) {
  if (caller?.kind !== "owner" && caller?.kind !== "module") throw new AuthorError("forbidden", "This author action requires a routed owner or application caller.");
}
function writeSource(context: AuthorContext, args: Record<string, unknown>) {
  object(args, ["path", "content"]);
  if (typeof args.content !== "string") throw new AuthorError("invalid", "Expected source text.");
  return context.files.write(relative(args.path), args.content);
}
function snapshotProject(files: SourceFiles, selection: unknown) {
  const project = object(selection, ["from", "files"]);
  if (!Array.isArray(project.files)) throw new AuthorError("invalid", "Select explicit project files.");
  return files.snapshotProject(workspaceDirectory(project.from), project.files);
}
function parseAuthoringMaterial(value: unknown, to: string) {
  const selection = object(value, ["from", "source", "artifacts", "build"], ["from", "source", "build"]);
  return parseImport({ ...selection, to, artifacts: selection.artifacts ?? [] });
}
function requirePassingStageChecks(checks: Check[]) {
  const failed = checks.filter(check => !check.ok);
  if (failed.length) throw new AuthorError("invalid", failed.map(check => `${check.name}: ${check.detail} ${check.guidance}`).join("\n"));
}
export async function authorTool(context: AuthorContext, id: string, args: Record<string, unknown>, caller: AuthorCaller): Promise<unknown> {
  authorizeAuthorTool(caller);
  switch (id) {
    case "template": {
      const input = parseTemplate(args);
      const template = moduleTemplate(input);
      if (!input.to) return template;
      const path = await context.files.writeTemplate(input.to, template.files);
      await writeWorkspaceShims(path, { uses: input.variant === "page" ? ["web.page-set"] : [], call: (target, callArgs) => context.call(target, callArgs) });
      return { kind: template.kind, name: template.name, path, files: template.files.map(({ path }) => ({ path })),
        next: template.next };
    }
    case "write": return writeSource(context, args);
    case "read": {
      object(args, ["path", "offset", "limit"], ["path"]);
      return context.files.read(relative(args.path), integer(args.offset, 0, SOURCE_LIMITS.fileBytes), integer(args.limit, SOURCE_LIMITS.readCharacters, SOURCE_LIMITS.readCharacters));
    }
    case "list": {
      object(args, ["path", "offset", "limit"], ["path"]);
      return context.files.list(args.path === "" || args.path === "." ? args.path : relative(args.path),
        integer(args.offset, 0, Number.MAX_SAFE_INTEGER), integer(args.limit, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER));
    }
    case "import": return context.files.import(parseImport(structuredInput(args, MATERIAL_LIMITS.recordBytes)));
    case "restore": {
      const release = text(args.release);
      const to = workspaceDirectory(args.to);
      await context.files.export(release + "/source", to, false, hash(args.materialDigest), release);
      await writeWorkspaceShims(to, { call: (target, callArgs) => context.call(target, callArgs) });
      return { release, to, next: "Build and test this copy. Report any missing source; export alone does not verify a rebuild." };
    }
    case "export": {
      const input = parseExport(structuredInput(args));
      const exported = await context.files.export(input.path, input.to, input.overwrite);
      await writeWorkspaceShims(exported.to, { call: (target, callArgs) => context.call(target, callArgs) });
      return exported;
    }
    case "validation-report": {
      object(args, ["id", "offset"], ["id"]);
      return context.files.readReport(reportOwner(caller), text(args.id), integer(args.offset, 0, Number.MAX_SAFE_INTEGER));
    }
    case "validate": {
      const { material, name: targetName, materialDigest, ...fields } = args;
      const input = parseValidate(fields);
      const call = (target: string, callArgs: Record<string, unknown>) => context.call(target, callArgs);
      const expectedMaterialDigest = materialDigest === undefined ? undefined : hash(materialDigest);
      const owner = reportOwner(caller);
      if (material === undefined) {
        if (targetName !== undefined) throw new AuthorError("invalid", "Supply material with name.");
        return validateWorkspace(context.files, input, { call, owner, expectedMaterialDigest });
      }
      limitInputBytes(args, MATERIAL_LIMITS.recordBytes);
      const expectedName = name(targetName);
      const files = await context.files.snapshotSelection(parseAuthoringMaterial(material, input.path));
      return validateSnapshot(files, input, {
        expectedName, expectedMaterialDigest, installTypecheckDependencies: true, call, reports: { files: context.files, owner },
      });
    }
    case "deliver": {
      limitInputBytes(args, MATERIAL_LIMITS.recordBytes);
      object(args, ["name", "material", "materialDigest", "to", "project"]);
      const sources = await snapshotProject(context.files, args.project);
      const projectDigest = materialSummary(sources).materialDigest;
      const target = name(args.name);
      const input = parseStage({ name: target, from: "sources/" + target, to: args.to,
        provenance: { kind: "local", label: "Validated runtime snapshot" } });
      const snapshot = await context.files.snapshotSelection(parseAuthoringMaterial(args.material, input.from));
      const validation = await validateSnapshot(snapshot, { path: input.from, runTests: true }, {
        expectedName: target, expectedMaterialDigest: hash(args.materialDigest), installTypecheckDependencies: true,
        call: (tool, input) => context.call(tool, input),
      });
      requirePassingStageChecks(validation.checks);
      if (!validation.tests.ran || !validation.tests.ok) throw new AuthorError("invalid", "Delivery requires passing application tests.");
      const frozen = packageMaterial(target, snapshot, input.provenance);
      await context.files.stage(input.to, frozen.files, JSON.stringify({ ...frozen.metadata, projectDigest }), sources);
      return { name: target, projectDigest, release: input.to, materialDigest: frozen.metadata.materialDigest, tested: true,
        moduleConfig: { source: { package: await context.files.workspacePath(input.to + "/source") } },
        next: "Runtime tested, not activated. Rebuild and test an author.restore copy to verify source recovery. See chrona-delivery for review." };
    }
    case "stage": {
      const { material, project, ...fields } = object(structuredInput(args, MATERIAL_LIMITS.recordBytes), ["name", "from", "to", "provenance", "material", "project"], ["name", "from", "to", "provenance"]);
      const input = parseStage(fields);
      const imported = material === undefined ? undefined : await context.files.import(parseAuthoringMaterial(material, input.from),
        files => requirePassingStageChecks(checkMaterial(files, input.name).checks));
      const staged = await stagePackage(context.files, input, imported?.materialDigest,
        project === undefined ? undefined : await snapshotProject(context.files, project));
      const { name, dir, materialDigest } = staged;
      return {
        ...staged, receipt: { name, dir, materialDigest },
        moduleConfig: { source: { package: await context.files.workspacePath(dir) } },
        tested: false, activated: false,
        next: `Staged with structural checks only. Tests have not run and nothing has been applied. Validate ${dir} before review. Only after user review, merge moduleConfig into modules["${name}"] without replacing existing settings and let the user run chrona apply.`,
      };
    }
    case "checkout": {
      const { workspace, projectRelease, ...fields } = object(args, ["moduleId", "hash", "to", "workspace", "projectRelease"], ["moduleId", "hash", "to"]);
      const input = parseCheckout(fields);
      if (projectRelease !== undefined && workspace === undefined) throw new AuthorError("invalid", "Project restore requires a fresh workspace.");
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
      const exported = await context.files.export(destination.path, destination.to, false, baseline.materialDigest,
        projectRelease === undefined ? undefined : text(projectRelease));
      await writeWorkspaceShims(exported.to, { call: (target, callArgs) => context.call(target, callArgs) });
      return { ...baseline, workspace: exported.to, projectRelease };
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
    case "receipt": {
      const input = parseReceipt(args);
      // Preserve pending, unknown, error and future receipt fields without retrying or inventing status.
      return context.call("modules.receipt", "admissionId" in input ? { admissionId: input.admissionId, key: input.requestKey } : input);
    }
    default: throw new AuthorError("invalid", "Unknown author tool.");
  }
}
