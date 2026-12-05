import { expect, test } from "bun:test";
import { mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishDirectory } from "./publish";

test("publishDirectory moves exact bytes, leaves occupied destinations intact and maps a missing source", async () => {
  const root = await mkdtemp(join(tmpdir(), "chrona-author-publish-"));
  try {
    const parent = await open(root);
    try {
      await mkdir(join(root, "temporary"));
      await mkdir(join(root, "occupied"));
      const bytes = Buffer.from([0, 255, 128]);
      await writeFile(join(root, "temporary", "payload"), bytes);
      expect(() => publishDirectory(parent, "temporary", "occupied")).toThrow(expect.objectContaining({ code: "conflict" }));
      expect(await readdir(join(root, "occupied"))).toEqual([]);
      expect(await readFile(join(root, "temporary", "payload"))).toEqual(bytes);
      expect(() => publishDirectory(parent, "missing", "release")).toThrow(expect.objectContaining({ code: "source_io" }));
      expect((await readdir(root)).sort()).toEqual(["occupied", "temporary"]);
      publishDirectory(parent, "temporary", "release");
      expect((await readdir(root)).sort()).toEqual(["occupied", "release"]);
      expect(await readFile(join(root, "release", "payload"))).toEqual(bytes);
    } finally {
      await parent.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
