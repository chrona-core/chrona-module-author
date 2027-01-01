import { AuthorError, hash, name, integer, structuredInput, object, parseCheckout, parseGitSource, parseSource, parseStage, parseTemplate, parseValidate, relative, text, workspaceDirectory } from "./contracts";
import { packageMaterial, stagePackage } from "./distribution";
import type { SourceFiles } from "./files";
import { SOURCE_LIMITS, digest, materialSummary, parseExport, parseImport } from "./material";
import { checkMaterial, validateSnapshot, validateWorkspace, type Check } from "./validate";
import { moduleTemplate } from "./template";
import { workspaceProviders, workspaceSdkNext, writeWorkspaceShims } from "./workspace-sdk";
import type { Submission } from './submission';
export type AuthorContext = { projectSdk?: (providers: string[]) => Promise<unknown>; checkSubmission?: (input: Submission) => Promise<void>; self: { moduleId: string; hash: string }; files: SourceFiles; call(target: string, args: Record<string, unknown>, options?: { key?: string }): Promise<unknown> };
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
function localSnapshot(files: SourceFiles, path: string, material: unknown, release: unknown) {
  if ((material === undefined) === (release === undefined)) throw new AuthorError("invalid", "Supply either release or material.");
  return release === undefined ? files.snapshotSelection(parseAuthoringMaterial(material, path))
    : files.snapshotRelease(workspaceDirectory(release));
}
async function prepareWorkspace(context: AuthorContext, path: string, uses?: string[], next?: string[]) {
  const issues: string[] = [];
  try {
    const shims = await writeWorkspaceShims(path, { uses, call: (target, args) => context.call(target, args) });
    if (!shims.hasChrona) issues.push("Host SDK declarations unavailable. Prepare with the matching Chrona CLI.");
  } catch {
    issues.push("Local SDK preparation failed. The exported files are preserved. Check .chrona and workspace-local.calls before preparing again.");
  }
  try {
    const providers = await workspaceProviders(path);
    if (context.projectSdk && providers.length) {
      const prepared = await context.projectSdk(providers).catch(() => undefined);
      if (prepared && typeof prepared === "object" && "prepared" in prepared && prepared.prepared === true) {
        const offline = workspaceSdkNext(providers);
        return [...issues, ...(next ?? []).filter(step => !offline.includes(step)),
          `Prepared ${providers.join(", ")} declarations in .chrona. Check .chrona/sdk.json; building requires separate approval for the same target.`];
      }
      issues.push(`SDK preparation for ${providers.join(", ")} unavailable. Project preserved. Check the local target and approval for this operation.`);
    }
    return [...issues, ...(next ?? workspaceSdkNext(providers))];
  } catch {
    return [...issues, "SDK preparation requires a readable module.config.ts. Restore the development project before running chrona package sdk ."];
  }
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
      const next = await prepareWorkspace(context, path, input.variant === "page" ? ["web.page-set"] : [], template.next);
      return { kind: template.kind, name: template.name, path, files: template.files.map(({ path }) => ({ path })), next };
    }
    case "write": return writeSource(context, args);
    case "read": {
      object(args, ["path", "offset", "limit"], ["path"]);
      return context.files.read(relative(args.path), integer(args.offset, 0, Number.MAX_SAFE_INTEGER), integer(args.limit, SOURCE_LIMITS.readCharacters, Number.MAX_SAFE_INTEGER));
    }
    case "list": {
      object(args, ["path", "offset", "limit"], ["path"]);
      return context.files.list(args.path === "" || args.path === "." ? args.path : relative(args.path),
        integer(args.offset, 0, Number.MAX_SAFE_INTEGER), integer(args.limit, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER));
    }
    case "import": return context.files.import(parseImport(structuredInput(args)));
    case "export": {
      const input = parseExport(structuredInput(args));
      const exported = await context.files.export(input.path, input.to, input.overwrite);
      return { ...exported, next: await prepareWorkspace(context, exported.to) };
    }
    case "validation-report": {
      object(args, ["id", "offset"], ["id"]);
      return context.files.readReport(reportOwner(caller), text(args.id), integer(args.offset, 0, Number.MAX_SAFE_INTEGER));
    }
    case "validate": {
      const { material, release, name: targetName, materialDigest, ...fields } = args;
      const input = parseValidate(fields, material !== undefined || release !== undefined);
      const call = (target: string, callArgs: Record<string, unknown>) => context.call(target, callArgs);
      const expectedMaterialDigest = materialDigest === undefined ? undefined : hash(materialDigest);
      const owner = reportOwner(caller);
      if (material === undefined && release === undefined) {
        if (targetName !== undefined) throw new AuthorError("invalid", "Supply material with name.");
        return validateWorkspace(context.files, input, { call, owner, expectedMaterialDigest });
      }
      const expectedName = name(targetName);
      const files = await localSnapshot(context.files, input.path, material, release);
      return validateSnapshot(files, input, {
        expectedName, expectedMaterialDigest, installTypecheckDependencies: true, call, reports: { files: context.files, owner },
      });
    }
    case "deliver": {
      object(args, ["name", "release", "material", "materialDigest", "to", "project"], ["name", "project"]);
      const sources = await snapshotProject(context.files, args.project);
      const projectDigest = materialSummary(sources).materialDigest;
      const target = name(args.name);
      const input = parseStage({ name: target, from: "sources/" + target, to: args.to === undefined ? `packages/${target}-${crypto.randomUUID()}` : args.to,
        provenance: { kind: "local", label: "Validated runtime snapshot" } });
      const snapshot = await localSnapshot(context.files, input.from, args.material, args.release);
      const validation = await validateSnapshot(snapshot, { path: input.from, runTests: true }, {
        expectedName: target, expectedMaterialDigest: args.materialDigest === undefined ? undefined : hash(args.materialDigest), installTypecheckDependencies: true,
        call: (tool, input) => context.call(tool, input),
      });
      requirePassingStageChecks(validation.checks);
      if (!validation.tests.ran || !validation.tests.ok) throw new AuthorError("invalid", "Delivery requires passing application tests.");
      const frozen = packageMaterial(target, snapshot, input.provenance);
      await context.checkSubmission?.({operation:'deliver', name:target, files:frozen.files, materialDigest:frozen.metadata.materialDigest, project:sources, projectDigest});
      await context.files.stage(input.to, frozen.files, JSON.stringify({ ...frozen.metadata, projectDigest }), context.self, sources);
      return { name: target, projectDigest, release: input.to, materialDigest: frozen.metadata.materialDigest, tested: true,
        moduleConfig: { source: { package: await context.files.workspacePath(input.to + "/source") } },
        next: "Runtime tested, not activated. See chrona-delivery for review." };
    }
    case "stage": {
      const { material, project, ...fields } = object(structuredInput(args), ["name", "from", "to", "provenance", "material", "project"], ["name", "from", "to", "provenance"]);
      const input = parseStage(fields);
      const imported = material === undefined ? undefined : await context.files.import(parseAuthoringMaterial(material, input.from),
        files => requirePassingStageChecks(checkMaterial(files, input.name).checks));
      const staged = await stagePackage(context.files, context.self, input, imported?.materialDigest,
        project === undefined ? undefined : await snapshotProject(context.files, project), context.checkSubmission);
      const { name, dir } = staged;
      return {
        ...staged,
        moduleConfig: { source: { package: await context.files.workspacePath(dir) } },
        tested: false, activated: false,
        next: `Staged with structural checks only. Tests have not run and nothing has been applied. Validate ${dir} before review. Only after user review, merge moduleConfig into modules["${name}"] without replacing existing settings and let the user run chrona apply.`,
      };
    }
    case "checkout": {
      const { workspace, discoverProjects, project, ...fields } = object(args, ["moduleId", "hash", "to", "workspace", "discoverProjects", "project"], ["moduleId", "hash"]);
      const input = parseCheckout(fields);
      const automatic = input.to === undefined;
      if (automatic && !discoverProjects && workspace === undefined) throw new AuthorError("invalid", "Supply a new absolute workspace for automatic checkout.");
      const selected = project === undefined ? undefined : object(project, ['release', 'projectDigest']);
      const ref = selected && { release: relative(selected.release), projectDigest: hash(selected.projectDigest) };
      if (discoverProjects !== undefined && typeof discoverProjects !== 'boolean') throw new AuthorError('invalid', 'Expected a boolean discoverProjects flag.');
      if ((discoverProjects && (workspace !== undefined || input.to === 'git' || ref)) || (ref && (workspace === undefined || !/^packages\/[a-z][a-z0-9-]*$/.test(ref.release))))
        throw new AuthorError('invalid', 'Discover without workspace or project. Restore with a selected packages/<stage> project and new workspace.');
      if (input.to === "git" && workspace !== undefined) throw new AuthorError("invalid", "Omit workspace to open Git, or set to to sources/<workspace> for material export.");
      const destination = workspace === undefined ? undefined : workspaceDirectory(workspace);
      const current = object(await context.call("modules.describe", { moduleId: input.moduleId }),
        ["id", "name", "description", "activeHash", "status"], ["id", "name", "activeHash"]);
      if (current.id !== input.moduleId || current.activeHash !== input.hash) throw new AuthorError("conflict", "The requested source version is no longer active.");
      const target = { name: name(current.name), moduleId: input.moduleId, expectedActiveHash: input.hash };
      const { admissionId } = await admit(context, digest(JSON.stringify(["checkout", context.self.moduleId, context.self.hash, target, input.to ?? "auto"])), target);
      if (input.to === "git") return context.call("modules.source", { format: "git", moduleId: input.moduleId, hash: input.hash, admissionId });
      const baseline = await context.call("modules.source", automatic
        ? { moduleId: input.moduleId, hash: input.hash, format: "auto", admissionId }
        : { ...input, admissionId });
      if (automatic || discoverProjects || ref) {
        if (!baseline || typeof baseline !== 'object' || !('moduleId' in baseline) || baseline.moduleId !== input.moduleId ||
            !('hash' in baseline) || baseline.hash !== input.hash || !('materialDigest' in baseline))
          throw new AuthorError('conflict', 'Kernel did not return the selected active baseline.');
        const materialDigest = hash(baseline.materialDigest);
        if ("repository" in baseline) {
          if (ref) throw new AuthorError("conflict", "Git source cannot restore a delivery project.");
          return baseline;
        }
        let choice = ref;
        if (!choice) {
          const items = await context.files.deliveryProjects(target.name, materialDigest);
          if (discoverProjects || items.length !== 1) return { ...baseline, projects: { items } };
          choice = items[0]!;
        }
        if (!destination) throw new AuthorError("invalid", "Supply a new workspace.");
        await context.files.exportProject(target.name, materialDigest, choice, destination);
        return { ...baseline, workspace: destination, project: choice, next: await prepareWorkspace(context, destination) };
      }
      if (!destination) return baseline;
      if (!baseline || typeof baseline !== "object" || !("materialDigest" in baseline) || typeof baseline.materialDigest !== "string") {
        throw new AuthorError("failed", "Source export did not return a material digest.");
      }
      const exported = await context.files.export(input.to!, destination, false, baseline.materialDigest);
      return { ...baseline, workspace: exported.to, next: await prepareWorkspace(context, exported.to) };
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
      return { ...baseline, ...(admission ? { admissionId: admission.admissionId, admission } : {}),
        ...(exported ? { workspace: exported.to, next: await prepareWorkspace(context, exported.to) } : {}) };
    }
    default: throw new AuthorError("invalid", "Unknown author tool.");
  }
}
