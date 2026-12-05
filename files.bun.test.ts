import { expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSourceFiles } from "./files";

test("source writes preserve exact UTF-8 bytes, executable bits and UTF-16 read offsets", async () => {
  const root = await mkdtemp(join(tmpdir(), "chrona-author-files-"));
  try {
    const files = createSourceFiles(root);
    const path = "sources/work/目录/working copy.txt";
    const text = "中🔧文\r\n";
    const size = Buffer.byteLength(text);
    expect(await files.write(path, "old")).toEqual({ path, size: 3 });
    await chmod(join(root, path), 0o751);
    expect(await files.write(path, text)).toEqual({ path, size });
    expect(await readFile(join(root, path))).toEqual(Buffer.from(text));
    expect((await stat(join(root, path))).mode & 0o777).toBe(0o700);
    expect(await files.read(path, 0, 3)).toEqual({ path, size, offset: 0, nextOffset: 3, content: "中🔧", eof: false });
    expect(await files.read(path, 3, 3)).toEqual({ path, size, offset: 3, nextOffset: 6, content: "文\r\n", eof: true });
    expect(await files.read(path, 6, 1)).toEqual({ path, size, offset: 6, nextOffset: 6, content: "", eof: true });
    await expect(files.read(path, 7, 1)).rejects.toMatchObject({ code: "invalid" });
    await expect(files.read(path, 0, 0)).rejects.toMatchObject({ code: "invalid" });
    expect(await files.list("sources/work/目录")).toEqual({ path: "sources/work/目录", entries: [{ kind: "file", name: "working copy.txt" }] });
    await expect(files.write("packages/release/source/index.ts", text)).rejects.toMatchObject({ code: "invalid" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
