/// <reference path="./self-validation.d.ts" />
import { applicationCall, chrona, ModelError, on } from "chrona";
import { AuthorError } from "./contracts";
import { createSourceFiles } from "./files";
import { authorTool } from "./workflow";
const context = { self: chrona.self, files: createSourceFiles(chrona.paths.content, [chrona.paths.data, chrona.paths.module]), call: (target: string, args: Record<string, unknown>, options?: { key?: string }) => applicationCall(target, args, options) };
on("tool", async event => {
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
