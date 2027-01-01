import { beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createSourceFiles } from "../files";
import { digest, MATERIAL_RECORD, type MaterialFile } from "../material";
import { moduleTemplate } from "../template";
import { checkMaterial, validateSnapshot } from "../validate";

const { CHRONA_TEST_WEB_PACKAGE: web, CHRONA_TEST_WEB_DIGEST: expected, CHRONA_TEST_BUILD_CACHE: cache } = process.env;
const name = "reading-list", path = `sources/${name}`;
const registration = "page-registration.json", inventory = "page-assets.json";
let release: MaterialFile[];

// Change the actual CLI output, including its outer hashes, so the negative cases
// exercise the inner Web checks rather than just failing material integrity.
function fixture() {
  const files = new Map(release.map(file => [file.path, file.bytes]));
  const json = (path: string) => JSON.parse(files.get(path)!.toString());
  const record = json(MATERIAL_RECORD), manifest = json("module.json"), page = json(registration), paths = json(inventory);
  function resource(key: string, text: string) {
    const ref = page.assets[key] ?? page.assets.vendorJavascript[key];
    files.set(paths[ref.name], Buffer.from(text));
    ref.sha256 = digest(text);
  }
  function snapshot() {
    for (const [file, data] of [["module.json", manifest], [registration, page], [inventory, paths]]) {
      if (files.has(file)) files.set(file, Buffer.from(JSON.stringify(data)));
    }
    record.artifacts = [...files].filter(([file]) => file !== MATERIAL_RECORD && !record.source.includes(file))
      .map(([path, bytes]) => ({ path, sha256: digest(bytes) }));
    files.set(MATERIAL_RECORD, Buffer.from(JSON.stringify(record)));
    return [...files].map(([path, bytes]) => ({ path, bytes }));
  }
  const check = () => checkMaterial(snapshot()).checks.find(item => item.name === "page-artifacts");
  return { files, record, manifest, page, paths, resource, snapshot, check };
}

test("loose scripts are not SDK page evidence or compatibility input", async () => {
  const manifest = { manifestVersion: 1, name, version: "1.0.0", entry: "run.sh", keepAlive: true };
  const files = [{ path: "module.json", bytes: Buffer.from(JSON.stringify(manifest)) }, { path: "run.sh", bytes: Buffer.from("exit 0") },
    ...["dist/page.js", "dist/ui.js", "dist/workspace.js", "page-bundle.js"].map(path =>
      ({ path, bytes: Buffer.from('throw Error("not a page")') }))];
  const calls: unknown[] = [];
  const result = await validateSnapshot(files, { path, runTests: false }, { async call(target, args) {
    calls.push({ target, args });
    return { blockers: ["manifest incompatible"] };
  } });
  expect(calls).toEqual([{ target: "modules.compatibility", args: { manifest, offline: true } }]);
  expect(result.checks.some(check => check.name === "page-artifacts")).toBeFalse();
  expect(result.checks).toContainEqual(expect.objectContaining({ ok: false, detail: "manifest incompatible" }));
  const builder = { path: ".chrona/web-ui/build-page.js", bytes: Buffer.from('throw Error("must not run")') };
  expect(checkMaterial([...files, builder]).checks).toContainEqual(expect.objectContaining({ ok: false, detail: expect.stringContaining("material path") }));
});

describe.skipIf(!web && !expected)("[AUTHOR-024] Web SDK release validation", () => {
  beforeAll(async () => {
    if (!web || !expected || !cache) throw Error("Set CHRONA_TEST_WEB_PACKAGE, CHRONA_TEST_WEB_DIGEST and CHRONA_TEST_BUILD_CACHE");
    const root = await mkdtemp(join(tmpdir(), "author-validation-"));
    try {
      const app = join(root, "app"), output = join(root, name), content = join(root, "content");
      await mkdir(content);
      for (const file of moduleTemplate({ name, description: "阅读清单", variant: "page" }).files) {
        await Bun.write(join(app, file.path), Buffer.from(file.content, file.encoding ?? "utf8"));
      }
      const result = Bun.spawnSync([process.execPath, "--no-install", resolve(import.meta.dir, "../../Chrona/apps/cli/src/index.ts"),
        "package", "build", app, output, "--cache", cache, "--sdk-package", `web@${expected}=${web}`]);
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      release = await createSourceFiles(content).snapshotRelease(output);
      expect(fixture().record.build.sdk).toMatchObject({ unbound: false, imports: { web: { digest: expected, unverified: false } } });
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  test("checks bundled JS and runs declared tests, without inferring compatibility or registering", async () => {
    const calls: string[] = [];
    const result = await validateSnapshot(release, { path, runTests: true }, { expectedName: name, async call(target, args) {
      calls.push(target);
      if (target === "workspace-local.calls") return { declaration: "export interface ChronaCalls {}" };
      expect(target).toBe("modules.compatibility");
      expect(Object.keys(args).sort()).toEqual(["manifest", "offline", "protobufMaterial"]);
      expect(args.offline).toBe(true);
      return { blockers: [] };
    } });
    expect(result, JSON.stringify(result.checks) + result.tests.output).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
    expect(calls.filter(target => target !== "workspace-local.calls")).toEqual(["modules.compatibility"]);
    expect(result.checks).toContainEqual(expect.objectContaining({ name: "page-artifacts", ok: true }));
    expect(result.checks.some(check => check.name === "typecheck")).toBeFalse();
    expect((await validateSnapshot(release, { path, runTests: false }))).toMatchObject({ ok: false, tests: { ran: false } });
  });

  test("locates missing business actions before any calls or tests", async () => {
    const f = fixture();
    f.manifest.tools = f.manifest.tools.filter((tool: { name: string }) => tool.name !== "remove");
    delete f.manifest.protobuf.methods.remove;
    const result = await validateSnapshot(f.snapshot(), { path, runTests: true }, { async call() { throw Error("unexpected call"); } });
    expect(result.tests).toMatchObject({ ran: false, reason: "checks_failed" });
    expect(result.checks).toContainEqual(expect.objectContaining({ name: "page-artifacts", ok: false,
      detail: expect.stringMatching(/page-registration.json.*main.tools.*remove.*module.json/),
      guidance: expect.stringMatching(/business tool.*remove.*page\(\)/) }));
    for (const key of ["content", "transfer"]) {
      const invalid = fixture();
      invalid.page.pages[0][key] = { tool: "page-assets" };
      expect(invalid.check()?.detail).toContain(`${key}.tool`);
    }
  });

  test("checks declared keys and private reader; dynamic registration has no static action list", () => {
    const f = fixture();
    f.manifest.registrationKeys["web.page-set"] = ["other"];
    expect(f.check()?.detail).toContain("main");
    f.manifest.registrationKeys["web.page-set"] = ["main", "sidebar"];
    expect(f.check()?.detail).toContain("sidebar");
    const dynamic = f.page.assets;
    delete f.page.pages;
    delete f.page.assets;
    Object.assign(f.page, dynamic);
    expect(f.check()?.ok).toBeTrue();
    f.manifest.tools.find((tool: { name: string }) => tool.name === "page-assets").agentCallable = true;
    expect(f.check()?.detail).toContain("page-assets");
  });

  test("locates missing, unresolved and inconsistent SDK source evidence", () => {
    const f = fixture(), sdk = f.record.build.sdk, source = sdk.imports.web;
    delete sdk.imports.web;
    expect(f.check()?.detail).toContain("build.sdk.imports.web");
    sdk.imports.web = source;
    sdk.unbound = true;
    expect(f.check()?.detail).toContain("build.sdk.unbound");
    sdk.unbound = false;
    source.unverified = true;
    expect(f.check()?.detail).toContain("unverified");
    source.unverified = false;
    source.runtime.specifier = "@other/ui";
    expect(f.check()?.detail).toContain("@other/ui");
    source.runtime.specifier = "@chrona/web-ui";
    sdk.imports.another = source;
    expect(f.check()?.detail).toContain("build.sdk.imports.another");
    delete sdk.imports.another;
    const symbols = source.externalSymbols;
    source.externalSymbols = {};
    expect(f.check()?.detail).toContain("react");
    source.externalSymbols = symbols;
    source.symbols = source.symbols.filter((name: string) => name !== "PageShell");
    expect(f.check()?.detail).toContain("PageShell");
    expect(f.check()?.detail).toContain(expected!);
    expect(f.check()?.guidance).toContain("--sdk-package");
    delete source.builder;
    expect(checkMaterial(f.snapshot()).checks[0]?.detail).toContain("imports.web.builder");
  });

  test("checks recorded resources, not legacy filenames or script contents", () => {
    const f = fixture();
    f.files.set("page-bundle.js", Buffer.from("throw Error('not a page')"));
    const old = f.paths["page.js"];
    f.files.set("dist/reading.js", f.files.get(old)!);
    f.files.delete(old);
    f.paths["page.js"] = "dist/reading.js";
    expect(f.check()?.ok).toBeTrue();
    f.files.set("dist/reading.js", Buffer.from("export default 0"));
    expect(f.check()?.detail).toContain("SHA-256");
    f.paths["page.js"] = "../reading.js";
    expect(f.check()?.detail).toContain("../reading.js");
  });

  test("a bundled entry does not hide errors in separately selected TypeScript source", async () => {
    const f = fixture(), source = "src/selected.ts";
    f.files.set(source, Buffer.from('export const title: string = 1;'));
    f.record.source.push(source);
    const result = await validateSnapshot(f.snapshot(), { path, runTests: true });
    expect(result.tests).toMatchObject({ ran: false, reason: "checks_failed" });
    expect(result.diagnostics.items).toContainEqual(expect.objectContaining({ file: source, code: 2322 }));
  });

  test("rejects incomplete or malformed runtime artifacts before executing any tests", async () => {
    const missing = fixture();
    missing.files.delete(registration);
    expect(missing.check()).toMatchObject({ ok: false, detail: expect.stringContaining(registration) });
    for (const key of ["entry", "migrate"]) {
      const f = fixture();
      f.manifest.data = { schema: 2, migrate: "migrate.ts" };
      const entry = typeof f.manifest.entry === "string" ? f.manifest.entry : f.manifest.entry.path;
      const script = key === "entry" ? entry : "migrate.ts";
      f.files.set("migrate.ts", Buffer.from("export {}"));
      f.files.set(script, Buffer.from("export const = ;"));
      const result = await validateSnapshot(f.snapshot(), { path, runTests: true });
      expect(result.tests).toMatchObject({ ran: false, reason: "checks_failed" });
      expect(result.checks).toContainEqual(expect.objectContaining({ name: "runtime-artifact", ok: false, detail: expect.stringContaining(script) }));
    }
  });

  test("[WEB-024] custom byte limits, scoped CSS, import map and vendor checks", () => {
    const f = fixture();
    const js = f.files.get(f.paths["page.js"])!.toString();
    const padded = js + " ".repeat(256 * 1024 - Buffer.byteLength(js));
    const css = '/* @import */ .box::after {content: "@scope"}'.padEnd(64 * 1024);
    f.resource("javascript", padded);
    f.resource("css", css);
    f.page.assets.vendorJavascript = { "vendor-0.js": { name: "vendor-0.js" } };
    f.paths["vendor-0.js"] = "dist/vendor-0.js";
    f.resource("vendor-0.js", "export const value = 1".padEnd(256 * 1024 + 1));
    expect(f.check()?.ok).toBeTrue();
    f.resource("javascript", padded + " ");
    expect(f.check()?.detail).toContain("256 KiB");
    f.resource("javascript", js);
    f.resource("css", css + " ");
    expect(f.check()?.detail).toContain("64 KiB");
    f.resource("css", '@import "other.css";');
    expect(f.check()?.detail).toContain("scope");
    f.resource("css", "");
    f.page.assets.vendorCss = { name: "vendor.css" };
    f.paths["vendor.css"] = "dist/page.vendor.css";
    f.resource("vendorCss", ".a{}".padEnd(64 * 1024 + 1));
    expect(f.check()?.ok).toBeTrue();
    f.resource("vendorCss", "@scope (.a){}");
    expect(f.check()?.detail).toContain("scope");
    delete f.page.assets.vendorCss;
    delete f.paths["vendor.css"];
    for (const source of ['import "undeclared";', 'import "./vendor-1.js";', 'import(name);', 'const reconcilerVersion = 1;']) {
      f.resource("vendor-0.js", source);
      expect(f.check(), source).toMatchObject({ ok: false, detail: expect.stringContaining("dist/vendor-0.js") });
    }
    f.resource("javascript", "export const Page = () => null");
    expect(f.check()?.detail).toContain("default");
  });
});
