import { strict as assert } from "node:assert";
import { link, mkdir, mkdtemp, open, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuthorError, parseReceipt, parseStage, parseSubmit } from "./contracts";
import { packageMaterial, stagePackage } from "./distribution";
import { createSourceFiles, SOURCE_LIMITS } from "./files";
import { digest, materialSummary } from "./material";
import { authorTool, type AuthorContext } from "./workflow";
// @ts-expect-error Chrona supplies the isolated test kernel.
import { paths, startModule } from "chrona/testing";

const version = "a".repeat(64), materialDigest = "b".repeat(64);
const intent = { changes: ["Create a fixture"], preserves: ["No network"] };
const submission = { admissionId: "admission-1", requestKey: "material-1", item: { name: "fixture", dir: "packages/release/source", intent } };
const source = { admissionId: "admission-1", moduleId: "fixture-id", hash: version, to: "sources/imported" };
const stage = { name: "fixture", from: "sources/work", to: "packages/release", provenance: { kind: "local", label: "Offline fixture" } };
const manifestText = JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "fixture", entry: "index.ts", tools: [], keepAlive: true, effects: [] });
const workspaceCalls = (args: Record<string, unknown>) => {
  assert.deepEqual(args, { uses: [], admin: false });
  return { declaration: "export interface ChronaCalls {}\n" };
};
const owner = { kind: "owner" as const, via: null }, provider = { kind: "provider" as const, runId: "r" };
const input = (value: unknown) => ({ input: value });
const root = await mkdtemp(join(tmpdir(), "author-source-"));
try {
  const content = join(root, "content"), outside = join(root, "outside");
  await mkdir(content); await mkdir(outside);
  const files = createSourceFiles(content);
  assert.deepEqual(await files.list(""), { path: "", entries: [] });
  assert.deepEqual(await files.list("."), { path: "", entries: [] });
  await assert.rejects(files.list("sources"), { code: "not_found" });
  assert.throws(() => parseReceipt({ receiptId: "r", admissionId: "a", requestKey: "k" }), AuthorError);
  assert.throws(() => parseReceipt({ latest: true }), AuthorError);
  assert.throws(() => parseSubmit({ ...submission, root: "/host" }), AuthorError);
  assert.throws(() => parseSubmit({ admissionId: submission.admissionId, requestKey: submission.requestKey, items: [submission.item] }), AuthorError);
  assert.throws(() => parseSubmit({ ...submission, item: { ...submission.item, dir: "../elsewhere" } }), AuthorError);
  assert.throws(() => parseSubmit({ ...submission, item: [submission.item] }), AuthorError);
  await files.write("sources/work/module.json", manifestText);
  await files.write("sources/work/index.ts", "export const fixture = true;\n");
  await files.write("sources/work/lib/note.txt", "quote: \"\\\n😀".repeat(300));
  const part = await files.read("sources/work/lib/note.txt", 0, 1000);
  assert.equal(part.nextOffset, 1000); assert.equal(part.eof, false);
  assert.ok(Buffer.byteLength(JSON.stringify(part)) <= SOURCE_LIMITS.outputBytes);
  let combined = part.content, cursor = part;
  while (!cursor.eof) { cursor = await files.read("sources/work/lib/note.txt", cursor.nextOffset); combined += cursor.content; }
  assert.equal(combined, "quote: \"\\\n😀".repeat(300));
  assert.equal((await files.list("sources/work")).entries.length, 3);
  for (const path of ["/etc/passwd", "../outside", "sources/work/../../outside", "sources/work/./x", "sources/work//x", "sources/work/x\\y", "sources/work/.git/config", "sources/work/x\0y", "packages/release/source/index.ts", "sources/work/node_modules/x", "sources/work/a:b"]) {
    await assert.rejects(files.write(path, "escape"), AuthorError);
  }
  await assert.rejects(files.write("sources/work/large.ts", "x".repeat(SOURCE_LIMITS.fileBytes + 1)), { code: "too_large" });
  await writeFile(join(content, "sources/work/large.ts"), "x".repeat(SOURCE_LIMITS.fileBytes + 1));
  await assert.rejects(files.read("sources/work/large.ts"), { code: "too_large" });
  await assert.rejects(files.snapshot("sources/work"), { code: "too_large" });
  await rm(join(content, "sources/work/large.ts"));
  await writeFile(join(outside, "keep"), "unchanged");
  await symlink(join(outside, "keep"), join(content, "sources/work/link"));
  await assert.rejects(files.read("sources/work/link"), AuthorError);
  await assert.rejects(files.write("sources/work/link", "overwritten"), AuthorError);
  await assert.rejects(files.snapshot("sources/work"), AuthorError);
  await assert.rejects(files.list("sources/work"), AuthorError);
  await rm(join(content, "sources/work/link"));
  await symlink(outside, join(content, "sources/work/directory-link"));
  await assert.rejects(files.write("sources/work/directory-link/keep", "overwritten"), AuthorError);
  await assert.rejects(files.read("sources/work/directory-link/keep"), AuthorError);
  await rm(join(content, "sources/work/directory-link"));
  await link(join(outside, "keep"), join(content, "sources/work/hard"));
  await assert.rejects(files.write("sources/work/hard", "overwritten"), { code: "unsafe_source" });
  await assert.rejects(files.read("sources/work/hard"), { code: "unsafe_source" });
  await rm(join(content, "sources/work/hard"));
  assert.equal(await readFile(join(outside, "keep"), "utf8"), "unchanged");
  await symlink(content, join(root, "alias"));
  await assert.rejects(createSourceFiles(join(root, "alias")).read("sources/work/index.ts"), { code: "unsafe_source" });

  await files.write("sources/work/module.json", JSON.stringify({ name: "other", entry: "index.ts" }));
  await assert.rejects(stagePackage(files, parseStage(stage)), /manifest name/);
  await assert.rejects(readFile(join(content, "packages/release/provenance.json")), { code: "ENOENT" });
  await files.write("sources/work/module.json", JSON.stringify({ name: "fixture", entry: "missing.ts" }));
  await assert.rejects(stagePackage(files, parseStage(stage)), /entry/);
  await files.write("sources/work/module.json", manifestText);
  await symlink(outside, join(content, "packages"));
  await assert.rejects(stagePackage(files, parseStage(stage)), AuthorError);
  await rm(join(content, "packages"));
  await files.write("sources/work/chrona-material.json", JSON.stringify({ schema: 1, source: ["module.json", "index.ts", "lib/note.txt"], artifacts: [], build: { commands: [], toolchain: "bun", target: "host" } }));
  const staged = await stagePackage(files, parseStage(stage));
  assert.equal(staged.dir, "packages/release/source"); assert.equal(staged.files, 4);
  assert.equal(await readFile(join(content, staged.dir, "module.json"), "utf8"), manifestText);
  const metadata = JSON.parse(await readFile(join(content, staged.metadata), "utf8"));
  assert.equal(metadata.provenanceAuthority, "caller-declared");
  assert.equal(metadata.materialDigest, staged.materialDigest);
  assert.deepEqual(metadata.provenance, stage.provenance);
  const oldSource = await open(join(content, "sources/work/index.ts"), "r");
  try {
    await files.write("sources/work/index.ts", "export const fixture = false;\n");
    assert.equal(await oldSource.readFile("utf8"), "export const fixture = true;\n", "write replaces the old inode rather than truncating it");
  } finally { await oldSource.close(); }
  assert.equal(await readFile(join(content, staged.dir, "index.ts"), "utf8"), "export const fixture = true;\n");
  await assert.rejects(stagePackage(files, parseStage(stage)), AuthorError);
  assert.notEqual(packageMaterial("fixture", await files.snapshot("sources/work"), parseStage(stage).provenance).metadata.materialDigest, metadata.materialDigest);
  const aggregate = [{ path: "module.json", bytes: Buffer.from(manifestText) }, { path: "index.ts", bytes: Buffer.from("x") }, ...Array.from({ length: 17 }, (_, i) => ({ path: `f${i}.ts`, bytes: Buffer.alloc(SOURCE_LIMITS.fileBytes) }))];
  assert.throws(() => packageMaterial("fixture", aggregate, parseStage(stage).provenance), { code: "too_large" });
  assert.throws(() => packageMaterial("fixture", [{ path: "module.json", bytes: Buffer.from(manifestText) }], parseStage(stage).provenance), /entry/);
  const tooMany = Array.from({ length: 201 }, (_, i) => ({ path: `f${i}.ts`, bytes: Buffer.from("x") }));
  assert.throws(() => packageMaterial("fixture", tooMany, parseStage(stage).provenance), { code: "too_large" });
  const currentMaterial = await files.snapshot("sources/work");
  assert.equal(packageMaterial("fixture", [...currentMaterial].reverse(), parseStage(stage).provenance).metadata.materialDigest, packageMaterial("fixture", currentMaterial, parseStage(stage).provenance).metadata.materialDigest);
  for (let i = 0; i < 17; i++) await files.write(`sources/oversize/f${i}.ts`, "x".repeat(SOURCE_LIMITS.fileBytes));
  await assert.rejects(files.snapshot("sources/oversize"), { code: "too_large" });
  for (let i = 0; i < 201; i++) await files.write(`sources/many/f${i}.ts`, "x");
  await assert.rejects(files.list("sources/many"), { code: "too_large" });
  await assert.rejects(files.snapshot("sources/many"), { code: "too_large" });

  const deepEntry = `${Array.from({ length: 13 }, (_, i) => `d${i}`).join("/")}/index.ts`;
  await files.write("sources/deep/module.json", JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "fixture", entry: { path: deepEntry, runtime: "bun" }, keepAlive: true, effects: [] }));
  await files.write(`sources/deep/${deepEntry}`, "export const deep = true;");
  await files.write("sources/deep/chrona-material.json", JSON.stringify({ schema: 1, source: ["module.json", deepEntry], artifacts: [], build: { commands: [], toolchain: "bun", target: "host" } }));
  const deep = await stagePackage(files, parseStage({ ...stage, from: "sources/deep", to: "packages/deep" }));
  assert.equal(await readFile(join(content, deep.dir, deepEntry), "utf8"), "export const deep = true;");
  assert.ok((await files.list("packages")).entries.some(entry => entry.name === "deep"), "portable nested source paths survive staging");

  const upstreamError = Object.assign(new Error("lost receipt"), { code: "unknown" });
  const calls: { target: string; args: Record<string, unknown>; options?: { key?: string } }[] = [];
  const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call(target, args, options) {
    if (target === "modules.compatibility") return { blockers: [], warnings: [] };
    if (target === "workspace-local.calls") return workspaceCalls(args);
    if (target === "web.catalog") return { runtime: "react" };
    calls.push({ target, args, options });
    throw upstreamError;
  } };
  const validation = await authorTool(context, "validate", { path: "sources/work", runTests: false }, owner) as { ok: boolean; path: string; checks: { name: string; ok: boolean }[]; tests: { ran: boolean } };
  assert.equal(validation.ok, true, JSON.stringify(validation));
  assert.equal(validation.path, "sources/work");
  assert.ok(validation.checks.some(check => check.name === "module.json" && check.ok));
  assert.equal(validation.tests.ran, false);
  assert.deepEqual(calls, [], "validation makes no publication calls");
  await assert.rejects(authorTool(context, "validate", { path: "sources/work", runTests: "no" }, owner), AuthorError);
  await assert.rejects(authorTool(context, "submit-admitted", submission, owner), error => error === upstreamError);
  const { requestKey: _requestKey, ...submittedArgs } = submission;
  assert.deepEqual(calls, [{ target: "modules.submit", args: submittedArgs, options: { key: submission.requestKey } }]);
  await assert.rejects(authorTool(context, "submit-admitted", submission, provider), { code: "forbidden" });
  await assert.rejects(authorTool(context, "write", { path: "sources/work/new.ts", content: "x" }, undefined), { code: "forbidden" });
  assert.equal(calls.length, 1, "unknown delivery never retries");
} finally { await rm(root, { recursive: true, force: true }); }

// Real SDK protocol, fake kernel, own temporary content only. No model, network or live database.
const receipt = { receiptId: "receipt-1", admissionId: "admission-1", requestKey: "material-1", state: "unknown", member: { name: "fixture", moduleId: "fixture-id", hash: version }, approvalId: null, future: { retain: true }, error: { code: "unknown", message: "Delivery uncertain" } };
const sourceResult = { moduleId: "fixture-id", hash: version, materialDigest };
const workspacePrefix = ".chrona-resources/workspace/";
const runtime = await startModule("index.ts", { stubs: {
  "workspace-local.calls": workspaceCalls,
  "modules.compatibility": () => ({ blockers: [], warnings: [] }),
  'qq.observation-points': (args: Record<string, unknown>) => {
    assert.deepEqual(args, {});
    return { json: '{"schema":1,"points":[]}' };
  },
  "modules.describe": () => ({ id: source.moduleId, name: "fixture", activeHash: version }),
  "modules.admit": () => ({ admissionId: source.admissionId }),
  "modules.source": async (args: Record<string, unknown>) => {
    const expected = { ...source, to: workspacePrefix + (args.to === workspacePrefix + "sources/mail-review" ? "sources/mail-review" : source.to) };
    assert.deepEqual(args, expected);
    const target = join(paths.content, expected.to);
    await mkdir(target, { recursive: true });
    await writeFile(join(target, "module.json"), manifestText);
    await writeFile(join(target, "index.ts"), "export const imported = true;\n");
    return sourceResult;
  },
  "modules.list": (args: Record<string, unknown>) => {
    assert.deepEqual(args, { name: "fixture", limit: 1 });
    return { items: [{ name: "fixture", id: "fixture-id", activeHash: null }] };
  },
  "modules.submit": async (args: Record<string, unknown>) => {
    if (!("target" in args)) {
      const { requestKey: _key, ...submitted } = submission;
      assert.deepEqual(args, { ...submitted, item: { ...submitted.item, dir: workspacePrefix + submitted.item.dir } });
      return receipt;
    }
    const target = { name: "fixture", moduleId: "fixture-id", expectedActiveHash: null };
    const dir = workspacePrefix + "sources/direct";
    const snapshot = await createSourceFiles(join(paths.content, workspacePrefix)).snapshot("sources/direct");
    const { materialDigest } = materialSummary(snapshot);
    assert.deepEqual(snapshot.map(file => file.path), ["chrona-material.json", "index.ts", "module.json"]);
    assert.deepEqual(args, { target, item: { name: "fixture", dir, intent, materialDigest } });
    return { ...receipt, requestKey: digest(JSON.stringify([target, materialDigest])) };
  },
  "modules.receipt": (args: Record<string, unknown>) => {
    assert.ok([{ receiptId: receipt.receiptId }, { admissionId: submission.admissionId, key: submission.requestKey },
      { requestKey: submission.requestKey }].some(selector => JSON.stringify(args) === JSON.stringify(selector)));
    return receipt;
  },
} });
const now = "2026-11-08T00:00:00Z";
async function tool(id: string, args: Record<string, unknown>, caller: typeof owner | typeof provider | { kind: "module"; module: string; moduleId: string; hash: string } = owner) {
  return runtime.send({ trigger: { kind: "tool", id, firedAt: now, args, caller }, now, params: {} });
}
const outputExamples: { tool: string; output: unknown }[] = [
  { tool: "build", output: { digest: "a".repeat(64), manifest: JSON.parse(manifestText) } },
];
async function result(id: string, args: Record<string, unknown>, caller: Parameters<typeof tool>[2] = owner) {
  const reply = await tool(id, args, caller);
  assert.equal(reply.error, undefined, id + ": " + reply.error);
  outputExamples.push({ tool: id, output: reply.result!.result });
  return reply.result!.result;
}
try {
  const template = await result("template", { name: "fixture", description: "A fixture" }, owner);
  assert.equal(template.kind, "module-template");
  const pageTemplate = await result("template", { name: "fixture", description: "A Web fixture", variant: "page" }, owner);
  assert.equal(pageTemplate.kind, "module-template");
  const pageFiles = (pageTemplate.files as { path: string }[]).map(file => file.path);
  assert.ok(pageFiles.includes("src/App.tsx"));
  const { artifacts } = await Bun.file(join(paths.module, "chrona-material.json")).json();
  const shipped = artifacts.map(({ path }: { path: string }) => path).filter((path: string) => path.startsWith("templates/page/"));
  assert.deepEqual(shipped.sort(), pageFiles.filter(path => path !== "module.config.ts").map(path => "templates/page/" + path).sort());
  assert.deepEqual(await result("list", { path: "" }, owner), { path: "", entries: [] });
  assert.deepEqual(await result("list", { path: "." }, owner), { path: "", entries: [] });
  assert.equal((await tool("list", { path: "sources" }, owner)).errorCode, "not_found");
  const entry = { kind: "module" as const, module: "web", moduleId: "web-id", hash: version };
  assert.ok((await tool("stage", input(stage), provider)).error);
  assert.ok((await tool("validate", {}, provider)).error);
  assert.ok((await tool("submit-admitted", submission, provider)).error);
  assert.ok((await tool("receipt", { receiptId: receipt.receiptId }, provider)).error);
  assert.ok((await tool("source", input(source), provider)).error);
  assert.ok((await tool("import", {}, provider)).error);
  assert.ok((await tool("export", {}, provider)).error);
  const workspace = await mkdtemp(join(tmpdir(), "author-sdk-workspace-"));
  try {
    const binary = Buffer.from([0, 255, 128, 42]);
    await writeFile(join(workspace, "module.json"), manifestText);
    await writeFile(join(workspace, "index.ts"), "export const fixture = true;\n");
    await writeFile(join(workspace, "payload.bin"), binary);
    await writeFile(join(workspace, ".gitignore"), "payload.bin\n");
    await result("import", input({ from: workspace, to: "sources/binary", source: ["module.json", "index.ts", ".gitignore"], artifacts: [{ path: "payload.bin" }], build: { commands: ["existing build"], toolchain: "existing tools", target: "fixture" } }), entry);
    const binaryStage = await result("stage", input({ ...stage, from: "sources/binary", to: "packages/binary" }), entry) as { dir: string };
    await result("export", input({ path: binaryStage.dir, to: join(workspace, "exported") }), entry);
    assert.deepEqual(await readFile(join(workspace, "exported/payload.bin")), binary);
    assert.ok((await tool("export", input({ path: binaryStage.dir, to: join(workspace, "exported") }), entry)).error);
    await writeFile(join(workspace, "exported/payload.bin"), "changed locally");
    await result("export", input({ path: binaryStage.dir, to: join(workspace, "exported"), overwrite: true }), entry);
    assert.deepEqual(await readFile(join(workspace, "exported/payload.bin")), binary, "overwrite reaches the source file exporter");
    const direct = await result("submit", { item: { name: "fixture", dir: "sources/direct", intent },
      material: { from: workspace, source: ["module.json", "index.ts"], build: { commands: [], toolchain: "Bun", target: "fixture" } } }, entry);
    assert.equal(direct.receiptId, receipt.receiptId);
    assert.match(direct.requestKey, /^[0-9a-f]{64}$/);
    assert.equal(runtime.calls.at(-1)?.params.key, direct.requestKey);

    const path = "sources/rejected";
    const property = `required_${"long_".repeat(28)}field`;
    const diagnosticsSource = Array.from({ length: 12 }, (_, i) => `const count${i}: { ${property}: number } = {};`).join("\n");
    await writeFile(join(workspace, "index.ts"), diagnosticsSource);
    const material = { from: workspace, source: ["module.json", "index.ts"], build: { commands: [], toolchain: "Bun", target: "fixture" } };
    const selection = { item: { name: "fixture", dir: path, intent }, material };
    const rejected = await result("submit", { ...selection, wait: 1 }, entry);
    assert.equal(rejected.status, "validation_failed");
    assert.ok(!Object.hasOwn(rejected, "receiptId"));
    assert.ok(JSON.stringify(rejected).length > 2000, "structured diagnostics can exceed the SDK error message limit");
    assert.deepEqual(rejected.checks.map(({ name, ok }: { name: string; ok: boolean }) => ({ name, ok })), [{ name: "typecheck", ok: false }]);
    const { items: first, ...firstPage } = rejected.diagnostics;
    assert.deepEqual(firstPage, { total: 12, shown: 8, omitted: 4, offset: 0, nextOffset: 8 });
    const admitted = await result("submit-admitted", { ...selection, admissionId: submission.admissionId, requestKey: submission.requestKey }, entry);
    assert.deepEqual(admitted, rejected);
    const continuation = { path, name: selection.item.name, material, materialDigest: rejected.materialDigest, diagnosticOffset: firstPage.nextOffset };
    const rest = await result("validate", continuation, entry);
    assert.equal(rest.ok, false);
    assert.equal(rest.materialDigest, rejected.materialDigest);
    const { items: remaining, ...remainingPage } = rest.diagnostics;
    assert.deepEqual(remainingPage, { total: 12, shown: 4, omitted: 8, offset: 8, nextOffset: null });
    assert.deepEqual([...first, ...remaining], Array.from({ length: 12 }, (_, i) => ({
      file: "index.ts", line: i + 1, column: 7, code: 2741,
      message: `Property '${property}' is missing in type '{}' but required in type '{ ${property}: number; }'.`,
    })));
    await assert.rejects(createSourceFiles(paths.content).snapshot(path), { code: "not_found" });
    await writeFile(join(workspace, "index.ts"), `${diagnosticsSource}\n// changed bytes`);
    assert.equal((await tool("validate", continuation, entry)).errorCode, "conflict");
  } finally { await rm(workspace, { recursive: true, force: true }); }
  assert.deepEqual(await result("source", input(source), entry), sourceResult);
  assert.deepEqual(await result("checkout", { moduleId: source.moduleId, hash: source.hash, to: "sources/mail-review" }), sourceResult);
  for (const path of ["sources/imported", "sources/mail-review"]) {
    assert.equal((await result("read", { path: `${path}/index.ts` }, owner) as { content: string }).content, "export const imported = true;\n");
  }
  await result("write", { path: "sources/work/module.json", content: manifestText }, owner);
  await result("write", { path: "sources/work/index.ts", content: "export const fixture = true;\n" }, owner);
  assert.ok((await tool("write", { path: "../escape", content: "no" }, owner)).error);
  await result("write", { path: "sources/range/large.ts", content: "x".repeat(65537) + "tail" }, owner);
  assert.equal((await result("read", { path: "sources/range/large.ts", offset: 65537 }, owner) as { content: string }).content, "tail");
  assert.ok((await tool("write", { path: "sources/work/huge", content: "x".repeat(2 * 1024 * 1024 + 1) }, owner)).error);
  assert.equal((await result("list", { path: "sources/work" }, owner) as { entries: unknown[] }).entries.length, 2);
  const validation = await result("validate", { path: "sources/work", runTests: false }, entry) as { ok: boolean; path: string; tests: { ran: boolean } };
  assert.equal(validation.ok, true);
  assert.equal(validation.path, "sources/work");
  assert.equal(validation.tests.ran, false);
  await result("write", { path: "sources/work/chrona-material.json", content: JSON.stringify({ schema: 1, source: ["module.json", "index.ts"], artifacts: [], build: { commands: [], toolchain: "bun", target: "host" } }) }, owner);
  const staged = await result("stage", input({ ...stage, requestKey: "" })) as { dir: string; files: number };
  assert.equal(staged.dir, submission.item.dir);
  assert.equal(staged.files, 3);
  assert.deepEqual(await result("submit-admitted", submission, entry), receipt);
  // Replay must still reach kernel even if local staged files changed or disappeared.
  await rm(join(paths.content, workspacePrefix, staged.dir), { recursive: true });
  assert.deepEqual(await result("submit-admitted", submission), receipt);
  assert.deepEqual(await result("receipt", { receiptId: receipt.receiptId }, entry), receipt);
  assert.deepEqual(await result("receipt", { admissionId: submission.admissionId, requestKey: submission.requestKey }), receipt);
  assert.deepEqual(await result("receipt", { requestKey: submission.requestKey }, entry), receipt);
  await result("write", { path: "sources/from-agent/note.txt", content: "current Agent material" }, entry);
  assert.equal((await result("read", { path: "sources/from-agent/note.txt" }, entry) as { content: string }).content, "current Agent material", "current Agent-selected file tools accept the originating owner-entry module identity");
  const mind = { kind: 'module' as const, module: 'mind', moduleId: 'mind-id', hash: version };
  const inventory = { moduleId: 'qq', hash: version };
  assert.ok((await tool('observation-points', inventory, owner)).error);
  assert.ok((await tool('observation-points', { ...inventory, moduleId: 'other' }, mind)).error);
  assert.deepEqual(await result('observation-points', inventory, mind), { json: '{"schema":1,"points":[]}' });
  assert.deepEqual(runtime.calls.at(-1)?.params.expectedTarget, { moduleId: 'qq', hash: version });
  const targets = runtime.calls.map((call: { params: { target?: string } }) => targetName(call.params.target));
  assert.ok(targets.includes("workspace-local.calls"));
  assert.deepEqual(targets.filter(target => target !== "modules.compatibility" && target !== "web.catalog" && target !== "workspace-local.calls"), ["modules.list", "modules.submit", "modules.list", "modules.source", "modules.describe", "modules.admit", "modules.source", "modules.submit", "modules.submit", "modules.receipt", "modules.receipt", "modules.receipt", "qq.observation-points"]);
  assert.ok(!targets.some((target: string) => target.startsWith("agent.") || target.startsWith("secrets.")));
  await writeFile(join(paths.data, "output-examples.json"), JSON.stringify(outputExamples));
  console.log("author: bounded files, distribution, exact forwarding, caller visibility and unknown receipts passed");
} finally { await runtime.stop(); }

function targetName(raw: unknown): string {
  if (typeof raw === "string") return raw;
  const target = raw as { moduleId: string; tool: string };
  const names: Record<string, string> = {};
  return `${names[target.moduleId] ?? target.moduleId.replace(/-id$/, "")}.${target.tool}`;
}
