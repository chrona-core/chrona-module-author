import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { parseModuleMaterial } from "@chrona/contracts/module-material";
import { sdkEvidence, sdkSource } from "@chrona/runtime-config/sdk-evidence";
import fc from "fast-check";
import { materialSummary, parseImport, parseMaterialRecord, validateMaterial, type MaterialFile } from "./material";
import { buildObservationInventory } from "./observation";

const path = fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/);
const bytes = fc.uint8Array({ minLength: 1, maxLength: 128 });
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const artifact = fc.record({ path: path.map(value => `dist/${value}`), bytes: bytes.map(value => Buffer.from(value)), executable: fc.boolean() });
const artifacts = fc.uniqueArray(artifact, { minLength: 1, maxLength: 8, selector: file => file.path });

test("material hash uses the exact path, size, bytes and executable mode", () => {
  const files = [
    { path: "z", bytes: Buffer.from([0x00, 0xff, 0x3a]), executable: true },
    { path: "a", bytes: Buffer.alloc(0) },
  ];
  const encoded = Buffer.concat([Buffer.from("a\0" + "644:0:\0z\0" + "755:3:"), files[0]!.bytes, Buffer.from([0])]);
  expect(materialSummary(files)).toEqual({ files: 2, bytes: 3, materialDigest: sha256(encoded) });
  fc.assert(fc.property(artifacts, fc.nat(), (files, offset) => {
    const original = materialSummary(files);
    expect(materialSummary([...files].reverse())).toEqual(original);
    const [first, ...rest] = files as [MaterialFile, ...MaterialFile[]];
    const changed = Buffer.from(first.bytes);
    const index = offset % changed.length;
    changed[index] = changed[index]! ^ 1;
    for (const different of [{ ...first, bytes: changed }, { ...first, executable: !first.executable }, { ...first, path: `moved/${first.path}` }]) {
      expect(materialSummary([different, ...rest]).materialDigest).not.toBe(original.materialDigest);
    }
  }));
});

test("material records round-trip and bind artifact bytes and mode to explicit membership", () => {
  fc.assert(fc.property(artifacts, (outputs) => {
    const source = { path: "module.json", bytes: Buffer.from("{}\n") };
    const build = { commands: ["build --offline"], toolchain: "fixture", target: "host" };
    const selection = { from: "/tmp/author-fixture", to: "sources/work", source: [source.path], build,
      artifacts: outputs.map(({ path, executable }) => ({ path, executable })) };
    const record = { schema: 1, source: selection.source, build,
      artifacts: outputs.map(({ path, executable, bytes }) => ({ path, executable, sha256: sha256(bytes) })) };
    const recordFile = { path: "chrona-material.json", bytes: Buffer.from(JSON.stringify(record)) };
    expect(parseImport(JSON.parse(JSON.stringify(selection)))).toEqual(selection);
    const parsed = parseMaterialRecord(recordFile.bytes);
    expect(parsed).toEqual(record);
    expect(parseMaterialRecord(Buffer.from(JSON.stringify(parsed)))).toEqual(parsed);
    const [first, ...rest] = outputs;
    expect(validateMaterial([recordFile, ...outputs, source]).record).toEqual(parsed);
    expect(() => validateMaterial([recordFile, { ...first!, executable: !first!.executable }, ...rest, source]))
      .toThrow(expect.objectContaining({ code: "conflict" }));
    expect(() => validateMaterial([recordFile, ...rest, source])).toThrow("Material record names missing files");
    expect(() => parseMaterialRecord(Buffer.from(JSON.stringify({ ...record, artifacts: [...record.artifacts, record.artifacts[0]] }))))
      .toThrow("Duplicate material paths");
  }));
});

test("[HOST-053] preserve standard provider and consumer SDK evidence without treating it as approval", () => {
  const file = (path: string, text: string) => ({ path, bytes: Buffer.from(text) });
  const provider = [
    file("sdk/catalog-sdk/index.js", "export const catalog = {}"), file("sdk/catalog-sdk/build.js", "export {}"),
    file("sdk/catalog-sdk/protobuf.json", "{}"),
    file("sdk/catalog-sdk/runtime.json", JSON.stringify({ specifier: "@test/catalog", path: "catalog.js",
      externals: { shared: "shared.js" }, resourceLoader: { path: "shared.js", sha256: sha256(Buffer.from("export const value = 1")), prefix: "/items/" } })),
    file("catalog.js", "export const publish = 1"), file("shared.js", "export const value = 1"),
  ];
  function snapshot(name: string, outputs: MaterialFile[], imports = {}) {
    const manifest = { name };
    const sdk = sdkEvidence(manifest, outputs, imports, false);
    const record = parseModuleMaterial({ schema: 1, source: ["module.json"],
      artifacts: outputs.map(({ path, bytes }) => ({ path, sha256: sha256(bytes) })),
      build: { commands: [], toolchain: "bun", target: "host", sdk } });
    const files = [file("module.json", JSON.stringify(manifest)), ...outputs, file("chrona-material.json", JSON.stringify(record))];
    expect(validateMaterial(files).record).toEqual(record);
    return { files, record };
  }
  const catalog = snapshot("catalog", provider);
  const source = sdkSource("catalog", materialSummary(catalog.files).materialDigest, provider);
  const client = snapshot("client", [file("main.js", 'import { publish } from "@test/catalog"; import { value } from "shared"; publish(value);')], { catalog: source });
  const sdk = client.record.build.sdk!;
  expect(sdk.imports.catalog).toMatchObject({ symbols: ["publish"], externalSymbols: { shared: ["value"] }, unverified: false });
  const encode = (sdk: unknown) => Buffer.from(JSON.stringify({ ...client.record, build: { ...client.record.build, sdk } }));
  const pending = { ...sdk, unbound: true, imports: { catalog: { ...sdk.imports.catalog, unverified: true } } };
  expect(parseMaterialRecord(encode(pending)).build.sdk).toEqual(pending);
  const changed = client.files.map(file => file.path === "chrona-material.json" ? { ...file, bytes: encode(pending) } : file);
  expect(materialSummary(changed).materialDigest).not.toBe(materialSummary(client.files).materialDigest);
  for (const patch of [{ digest: "bad" }, { builder: null }, { symbols: [""] }, { approved: true }, { unverified: 0 },
    { runtime: { ...source.runtime, path: "../catalog.js" } }, { runtime: { ...source.runtime, exports: [] } },
    { externalSymbols: { shared: [false] } }]) {
    expect(() => parseMaterialRecord(encode({ ...sdk, imports: { catalog: { ...sdk.imports.catalog, ...patch } } }))).toThrow();
  }
  for (const invalid of [null, {}, { ...sdk, unbound: "false" }, { ...sdk, imports: { Catalog: sdk.imports.catalog } }]) {
    expect(() => parseMaterialRecord(encode(invalid))).toThrow(/build.sdk/);
  }
  const runtime = catalog.record.build.sdk!.runtime!;
  for (const entry of [runtime, runtime.externals!.shared!, runtime.resourceLoader!]) {
    const original = entry.sha256;
    entry.sha256 = "0".repeat(64);
    const changed = catalog.files.map(item => item.path === "chrona-material.json" ? file(item.path, JSON.stringify(catalog.record)) : item);
    expect(() => validateMaterial(changed)).toThrow(/build.sdk.runtime/);
    entry.sha256 = original;
  }
});

test("observation declarations round-trip into exact inventory bytes and reject undeclared fields", () => {
  const point = fc.record({ id: path.map(value => `fixture.${value}`), windowMs: fc.integer({ min: 1000, max: 86_400_000 }),
    maxCount: fc.integer({ min: 1, max: 10_000 }), summary: fc.boolean() });
  const sources = new Set(["src/status.ts"]);
  fc.assert(fc.property(point, ({ summary, ...values }) => {
    const fields = ["pointId", "eventId", "count", "firstAt", ...(summary ? ["lastAt"] : [])];
    const entry = { ...values, source: "src/status.ts", symbol: "status", operation: "Read status", trigger: "Status is unavailable", fields };
    const declaration = { schema: 1, points: [entry] };
    const wire = Buffer.from(JSON.stringify(declaration));
    const inventory = buildObservationInventory(wire, sources, true);
    expect(inventory).toEqual(Buffer.from(`${JSON.stringify(declaration, null, 2)}\n`));
    expect(buildObservationInventory(inventory, sources, true)).toEqual(inventory);
    expect(() => buildObservationInventory(wire, new Set(), true)).toThrow("selected source file and symbol");
    expect(() => buildObservationInventory(Buffer.from(JSON.stringify({ schema: 1, points: [{ ...entry, fields: [...fields, "content"] }] })), sources))
      .toThrow("Observation fields must include");
  }));
});
