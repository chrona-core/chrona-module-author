/// <reference path="./self-validation.d.ts" />
import { applicationCall, chrona, ModelError, on } from "chrona";
import { relative, sep } from "node:path";
import { storage } from "chrona/storage";
import { buildGit } from "./build-git";
import { AuthorError } from "./contracts";
import { createSourceFiles } from "./files";
import { authorTool } from "./workflow";
import { proposals, type Reference, type Draft, type Revision } from './proposals';
const workspace = storage.resource("workspace", "tree");
const prefix = relative(chrona.paths.content, workspace).split(sep).join("/");
const plans = proposals(storage.resource('proposals', 'sqlite')());
const context = {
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
    return { result: await buildGit(repository, commit, output, context.call, web) };
  }
  if (event.id === 'observation-points') {
    if (event.caller?.kind !== 'module' || event.caller.module !== 'mind') throw new ModelError('forbidden', 'Mind is required');
    const { moduleId, hash } = event.args as { moduleId: string; hash: string };
    if (moduleId !== chrona.dependencies.qq) throw new ModelError('invalid', 'Only the QQ pilot has a version inventory');
    const binding = { moduleId, hash };
    const result = await chrona.call({ moduleId, tool: 'observation-points' }, {}, { expectedTarget: binding, timeoutMs: 3000 });
    // QQ currently serves its inventory as a serialized document.
    const inventory = JSON.parse((result as { json: string }).json);
    if (inventory?.schema !== 1 || !Array.isArray(inventory.points)) throw new ModelError('failed', 'Invalid QQ inventory');
    return { result: inventory };
  }
  try {
    if (event.id === 'review') {
      if (event.caller?.kind !== 'module' || event.caller.moduleId !== chrona.dependencies.chat || event.call?.executionRunId)
        throw new AuthorError('forbidden', 'Chat sidebar required');
      return { result: plans.review(event.args.runs as string[], event.args.proposalId as string | undefined) };
    }
    const run = event.caller?.kind === 'module' && event.caller.moduleId === chrona.dependencies.chat ? event.call?.executionRunId : undefined;
    if (['plan','proposals','proposal','revise'].includes(event.id)) {
      if (!run) throw new AuthorError('forbidden', 'Use this tool in the current Chat run.');
      const { runs } = await applicationCall<{runs: string[]}>('chat.proposal-context', { run });
      if (event.id === 'proposals') return { result: { items: plans.list(runs), projects: plans.projects(runs) } };
      if (event.id === 'proposal') return { result: plans.read(event.args as Reference, runs) };
      const saved = plans.save(run, runs, event.args as Draft | Revision);
      await applicationCall('chat.proposal-saved', { run, ...saved });
      return { result: { ...saved, next: 'Summarize this version for review in the workspace sidebar. Listen to the user’s reply before developing. No special wording is needed.' } };
    }
    const result = await authorTool(context, event.id, event.args, event.caller);
    if (run && event.id === 'template' && event.args.to) {
      const { name, path } = result as { name: string; path: string };
      plans.record(run, { name, path });
    } else if (run && event.id === 'deliver') {
      const { name, release, materialDigest } = result as { name: string; release: string; materialDigest: string };
      plans.record(run, { name, path: (event.args.project as {from: string}).from, release, materialDigest });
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
