/// <reference path="./self-validation.d.ts" />
import { applicationCall, chrona, ModelError, on, readItems } from "chrona";
import { submissions, type Health } from './submission';
import { relative, sep } from "node:path";
import { storage } from "chrona/storage";
import { buildGit } from "./build-git";
import { AuthorError } from "./contracts";
import { createSourceFiles } from "./files";
import { authorTool } from "./workflow";
import { projectHistory } from './projects';
const workspace = storage.resource("workspace", "tree");
const prefix = relative(chrona.paths.content, workspace).split(sep).join("/");
const projects = projectHistory(storage.resource('proposals', 'sqlite')());
const checks = submissions(storage.resource('submissions','sqlite')(), applicationCall, () => readItems<Health>(applicationCall, 'modules.health'));
const context = {
  async projectSdk(providers: string[]) {
    return applicationCall("modules.project-sdk", { providers });
  },
  checkSubmission: checks.check,
  self: chrona.self,
  files: createSourceFiles(workspace, [chrona.paths.content, chrona.paths.data, chrona.paths.module]),
  call(target: string, args: Record<string, unknown>, options?: { key?: string }) {
    if (target === "modules.source" && args.to) args = { ...args, to: prefix + "/" + args.to };
    return applicationCall(target, args, options);
  },
};
on("tool", async event => {
  if (event.id === 'build') {
    if (event.caller?.kind !== 'module' || event.caller.module !== 'store') throw new ModelError('forbidden', 'Store is required');
    const { repository, commit, output, web } = event.args as { repository: string; commit: string; output: string; web?: string };
    return { result: await buildGit(repository, commit, output, context.call, web, [], context.projectSdk) };
  }
  if (event.id === 'observation-points') {
    if (event.caller?.kind !== 'module' || event.caller.module !== 'mind') throw new ModelError('forbidden', 'Mind is required');
    const { moduleId, hash } = event.args as { moduleId: string; hash: string };
    if (moduleId !== chrona.dependencies.qq) throw new ModelError('invalid', 'Only the QQ pilot has a version inventory');
    const binding = { moduleId, hash };
    const result = await chrona.call({ moduleId, tool: 'observation-points' }, {}, { expectedTarget: binding, timeoutMs: 3000 });
    return { result };
  }
  try {
    if (event.id === 'submission-set') {
      if (event.caller?.kind !== 'module' || event.call?.executionRunId) throw new AuthorError('forbidden', 'Module registration required');
      return {result: await checks.register(event.caller, event.args.callbackId as string)};
    }
    if (event.id === 'projects') {
      if (event.caller?.kind !== 'module' || event.caller.module !== 'author-workflow' || event.call?.executionRunId)
        throw new AuthorError('forbidden', 'Workflow conversation scope required');
      const {runs, legacy} = event.args as {runs:string[]; legacy?: {id:string; version:number}};
      return {result:projects.history(runs, legacy)};
    }
    const run = event.caller?.kind === 'module' && event.caller.module === 'chat' ? event.call?.executionRunId : undefined;
    const result = await authorTool(context, event.id, event.args, event.caller);
    if (run && event.id === 'template' && event.args.to) {
      const { name, path } = result as { name: string; path: string };
      projects.record(run, { name, path });
    } else if (run && event.id === 'deliver') {
      const { name, release, materialDigest } = result as { name: string; release: string; materialDigest: string };
      projects.record(run, { name, path: (event.args.project as {from: string}).from, release, materialDigest });
    }
    // ProtoJSON emits repeated fields even when no workspace preparation was needed.
    if ((event.id === 'source' || event.id === 'checkout') && result && typeof result === 'object') {
      return { result: { next: [], ...result } };
    }
    return { result };
  }
  catch (error) {
    if (error instanceof AuthorError) {
      // Application-only codes are not SDK wire codes. An invalid error reply is
      // discarded by the channel and leaves the caller waiting for its deadline.
      const code = error.code === "unsafe_source" ? "invalid" : error.code === "source_io" ? "failed" : error.code;
      throw new ModelError(code, error.message);
    }
    throw error;
  }
});
