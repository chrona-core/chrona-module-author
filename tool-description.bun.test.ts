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

test("method descriptions preserve long text and mixed bindings fail", () => {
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
  const verify = (description: string, inline = false) => check({
    manifestVersion: 2, protobuf: { id: "starter", sha256, methods: { execute: method } },
    tools: [{ name: "execute", method, description }, ...(inline ? [{ ...legacy, description }] : [])],
  }, material);
  expect(verify(long).result).toMatchObject({ok:true});
  expect(verify(long).manifest).toMatchObject({tools:[{description:long}]});
  expect(verify("").result.ok).toBe(false);
  expect(verify(long,true).result.ok).toBe(false);
});
