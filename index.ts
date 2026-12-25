/// <reference path="./self-validation.d.ts" />
import { applicationCall, chrona, ModelError, on } from "chrona";
import { relative, sep } from "node:path";
import { storage } from "chrona/storage";
import { buildGit } from "./build-git";
import { AuthorError } from "./contracts";
import { createSourceFiles } from "./files";
import { authorTool } from "./workflow";
const workspace = storage.resource("workspace", "tree");
const prefix = relative(chrona.paths.content, workspace).split(sep).join("/");
const context = {
  self: chrona.self,
  files: createSourceFiles(workspace, [chrona.paths.content, chrona.paths.data, chrona.paths.module]),
  call(target: string, args: Record<string, unknown>, options?: { key?: string }) {
    if (target === "modules.source" && args.to) args = { ...args, to: prefix + "/" + args.to };
    if (target === "modules.submit") {
      const item = args.item as { dir: string; runtime?: { dir: string; digest: string } };
      args = { ...args, item: { ...item, dir: prefix + "/" + item.dir,
        ...(item.runtime && { runtime: { ...item.runtime, dir: prefix + "/" + item.runtime.dir } }) } };
    }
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
    return { result };
  }
  try { return { result: await authorTool(context, event.id, event.args, event.caller, event.call?.deadlineAt) }; }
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
