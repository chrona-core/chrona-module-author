import { expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSourceFiles, SOURCE_LIMITS } from "./files";
import { authorTool, type AuthorContext } from "./workflow";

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
    expect(await files.list("sources/work/目录")).toEqual({ path: "sources/work/目录", offset: 0, nextOffset: null, total: 1, entries: [{ kind: "file", name: "working copy.txt" }] });
    await expect(files.write("packages/release/source/index.ts", text)).rejects.toMatchObject({ code: "invalid" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-004] [AUTHOR-005] deep editable paths and UTF-16 cursors preserve BOM and complete characters", async () => {
  const root = await mkdtemp(join(tmpdir(), "author-range-"));
  try {
    const files = createSourceFiles(root);
    const context: AuthorContext = { files, self: { moduleId: "author", hash: "" }, async call() { throw Error(); } };
    const owner = { kind: "owner" };
    const dir = `sources/work/${Array(5).fill("x".repeat(200)).join("/")}`, path = `${dir}/note`;
    const content = "a".repeat(1999) + "😀尾";
    await authorTool(context, "write", { path, content }, owner);
    expect(await authorTool(context, "list", { path: dir, limit: 1 }, owner)).toMatchObject({ total: 1 });
    expect(await authorTool(context, "read", { path }, owner)).toMatchObject({ content: "a".repeat(1999), nextOffset: 1999, size: Buffer.byteLength(content) });
    expect(await files.read(path, 1999, 1)).toMatchObject({ content: "😀", nextOffset: 2001 });
    await expect(files.read(path, 2000)).rejects.toMatchObject({ code: "invalid" });
    expect((await files.read(path, 2001)).content).toBe("尾");
    await files.write(path, "\uFEFF😀");
    expect((await files.read(path)).content).toBe("\uFEFF😀");
    const escapedPath = `sources/work/${Array(12).fill('"'.repeat(200)).join("/")}/text`;
    const escaped = "\0".repeat(999) + "😀" + "\0".repeat(999);
    await files.write(escapedPath, escaped);
    const first = await files.read(escapedPath);
    expect(first.eof).toBe(false);
    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(SOURCE_LIMITS.outputBytes);
    expect(first.content + (await files.read(escapedPath, first.nextOffset)).content).toBe(escaped);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("[AUTHOR-006] directory pages fit serialized bytes, including long escaped names, and cover every entry", async () => {
  const root = await mkdtemp(join(tmpdir(), "author-list-"));
  try {
    const files = createSourceFiles(root), path = "sources/work";
    const names = Array.from({ length: 231 }, (_, i) => `${String(i).padStart(3, "0")}-${'"中😀'.repeat(20)}`);
    for (const name of names) await files.write(`${path}/${name}`, "");
    const seen: string[] = [];
    for (;;) {
      const page = await files.list(path, seen.length);
      expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(SOURCE_LIMITS.outputBytes);
      expect(page.total).toBe(names.length);
      expect(page.offset).toBe(seen.length);
      expect(page.entries.length).toBeGreaterThan(0);
      seen.push(...page.entries.map(entry => entry.name));
      if (page.nextOffset === null) break;
      expect(page.nextOffset).toBe(seen.length);
    }
    expect(seen).toEqual(names);
    expect(await files.list(path, 1, 2)).toMatchObject({ offset: 1, nextOffset: 3 });
    await expect(files.list(path, names.length + 1)).rejects.toMatchObject({ code: "invalid" });
    await expect(files.list(path, 0, 0)).rejects.toMatchObject({ code: "invalid" });
  } finally { await rm(root, { recursive: true, force: true }); }
});
