import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { digest, MATERIAL_RECORD, type MaterialFile } from "./material";
import { checkMaterial } from "./validate";

const legacy = { name: "list", parameters: { type: "object" }, output: { type: "object" } };
function check(manifest: object, files: MaterialFile[] = []) {
  const data = { name: "fixture", version: "1.0.0", entry: "index.ts", ...manifest };
  const { checks, manifest: parsed } = checkMaterial([
    { path: "module.json", bytes: Buffer.from(JSON.stringify(data)) },
    { path: "index.ts", bytes: Buffer.from("export {};") }, ...files,
  ]);
  return { result: checks.find(item => item.name === "module.json"), manifest: parsed };
}

const long = "工具说明".repeat(1024) + "完整结尾";

test("v1 inline tools require a non-empty description and preserve long text", () => {
  const verify = (description: unknown) => check({ manifestVersion: 1, tools: [{ ...legacy, description }] });
  for (const description of [undefined, null, 1, ""]) {
    expect(verify(description).result).toMatchObject({ ok: false, detail: expect.stringContaining("non-empty description") });
  }
  for (const description of ["x", long]) {
    const { result, manifest } = verify(description);
    expect(result).toMatchObject({ ok: true });
    expect(manifest).toMatchObject({ tools: [{ description }] });
  }
});

test("mixed v2 method and inline tools require non-empty descriptions and preserve long text", () => {
  const method = "chrona.starter.v1.EchoService/Execute";
  const files = ["descriptor.bin", ...["ExecuteRequest", "ExecuteResponse"].map(name =>
    `schema/chrona.starter.v1.${name}.jsonschema.strict.bundle.json`)].map(name => ({
    path: `contracts/protobuf/starter/${name}`,
    bytes: readFileSync(new URL(`./templates/tool/generated/${name}`, import.meta.url)),
  }));
  const sha256 = digest(Buffer.concat(files.flatMap(({ path, bytes }) => [
    Buffer.from(`${path}\0${bytes.length}\0`), bytes, Buffer.from("\0"),
  ])));
  const record = { schema: 1, source: ["module.json", "index.ts"],
    artifacts: files.map(({ path, bytes }) => ({ path, sha256: digest(bytes) })),
    build: { commands: ["generate"], toolchain: "protobuf", target: "starter" } };
  const material = [...files, { path: MATERIAL_RECORD, bytes: Buffer.from(JSON.stringify(record)) }];
  const verify = (description: string, legacyDescription: string) => check({
    manifestVersion: 2, protobuf: { id: "starter", sha256, methods: { execute: method } },
    tools: [{ name: "execute", method, description }, { ...legacy, description: legacyDescription }],
  }, material);
  const inline = `List ${long}`;
  const { result, manifest } = verify(long, inline);
  expect(result).toMatchObject({ ok: true });
  expect(manifest).toMatchObject({ tools: [{ description: long }, { description: inline }] });
  expect(verify("", inline).result).toMatchObject({ ok: false });
  expect(verify(long, "").result).toMatchObject({ ok: false });
});
