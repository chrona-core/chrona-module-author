import { chrona, on } from "chrona";
import { join } from "node:path";

on("tool", async () => ({ result: {
  hash: chrona.self.hash,
  data: await Bun.file(join(chrona.paths.data, "state")).text(),
  artifact: Array.from(await Bun.file(join(chrona.paths.module, "bin", "payload")).bytes()),
} }));
