import { expect, test } from "bun:test";
import { fromBinary, fromJson, toBinary, toJson, type DescMessage } from "@bufbuild/protobuf";
import { createValidator } from "@bufbuild/protovalidate";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSourceFiles } from "./files";
import { WorkspaceService } from "./generated/ts/chrona/author/v1/workspace_pb";
import { moduleTemplate } from "./template";
import { EchoService } from "./templates/tool/generated/ts/chrona/starter/v1/echo_pb";

test("[SDK-080] [SDK-082] generated Author and starter messages preserve required empty strings", () => {
  const validator = createValidator();
  function check(schema: DescMessage, value: Record<string, string>) {
    const message = fromJson(schema, value);
    expect(validator.validate(schema, message).kind).toBe("valid");
    expect(toJson(schema, fromBinary(schema, toBinary(schema, message)))).toEqual(value);
    for (const key of Object.keys(value)) {
      const missing = { ...value };
      delete missing[key];
      expect(validator.validate(schema, fromJson(schema, missing)).kind).toBe("invalid");
      expect(validator.validate(schema, fromJson(schema, { ...value, [key]: null })).kind).toBe("invalid");
      expect(() => fromJson(schema, { ...value, [key]: 0 })).toThrow();
    }
    expect(() => fromJson(schema, { ...value, extra: true })).toThrow();
  }
  const write = WorkspaceService.method.write;
  const echo = EchoService.method.execute;
  check(write.input, { path: "sources/edit/file", content: "" });
  check(echo.input, { input: "" });
  check(echo.output, { text: "" });
});

test("[AUTHOR-023] [SDK-084] inline and workspace starter files preserve the generator's bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "chrona-template-"));
  try {
    const content = join(root, "content"), source = join(root, "source");
    await mkdir(content);
    const input = { name: "offline-tool", description: "Check the tool starter" };
    const template = moduleTemplate(input);
    expect(moduleTemplate(input)).toEqual(template);
    expect(template.files.filter(file => file.encoding)).toMatchObject([{ path: "generated/descriptor.bin", encoding: "base64" }]);
    await createSourceFiles(content).writeTemplate(source, template.files);
    for (const file of template.files) {
      const bytes = await readFile(join(source, file.path));
      expect(bytes.toString(file.encoding)).toBe(file.content);
      if (file.path.startsWith("generated/") || file.path.startsWith("proto/")) {
        expect(bytes).toEqual(await readFile(join(import.meta.dirname, "templates/tool", file.path)));
      }
    }
    expect(JSON.parse(await readFile(join(source, "package.json"), "utf8")).name).toBe(input.name);
    expect(Bun.JSONC.parse(await readFile(join(source, "bun.lock"), "utf8")).workspaces[""].name).toBe(input.name);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("[SDK-083] page preview rejects inline schemas and refuses unverified methods", async () => {
  const { previewTools } = await import("./templates/page/preview-tools");
  const root = await mkdtemp(join(tmpdir(), "chrona-preview-"));
  try {
    const path = join(root, "module.json");
    const tool = { name: "list", description: "List items", visibility: ["owner"], parameters: { type: "object" }, output: { type: "object" } };
    const legacy = { name: "fixture", manifestVersion: 1, version: "1.0.0", entry: "index.ts", tools: [tool] };
    await Bun.write(path, JSON.stringify(legacy));
    await expect(previewTools(path)).rejects.toThrow();
    for (const invalid of [
      { ...legacy, tools: [{ ...tool, method: "chrona.fixture.v1.ItemsService/List" }] },
      { ...legacy, manifestVersion: 2, protobuf: {} },
    ]) {
      await Bun.write(path, JSON.stringify(invalid));
      await expect(previewTools(path)).rejects.toThrow();
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
