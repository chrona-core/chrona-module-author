import { expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { previewTools } from "../templates/page/preview-tools";

const installed = join(process.env.CHRONA_TEST_RELEASE ?? join(import.meta.dirname, "../../release"), "author");
const manifestPath = join(installed, "module.json");
const method = "chrona.author.v1.WorkspaceService/ObservationPoints";

test("preview resolves the installed v2 tool and its bundled schemas", async () => {
  const { tools } = await previewTools(manifestPath);
  const tool = tools.find(tool => tool.name === "observation-points");
  expect(tool?.rpc?.name).toBe(method);
  expect(tool?.inputSchema.$id).toBe("chrona.author.v1.ObservationPointsRequest.jsonschema.strict.bundle.json");
  expect(tool?.outputSchema.$id).toBe("chrona.author.v1.ObservationPointsResponse.jsonschema.strict.bundle.json");
});

test("preview rejects a v2 mapping that disagrees with the installed tool method", async () => {
  const root = await mkdtemp(join(tmpdir(), "preview-mismatch-"));
  try {
    for (const path of ["chrona-material.json", "contracts/protobuf"]) {
      await cp(join(installed, path), join(root, path), { recursive: true });
    }
    const raw = await Bun.file(manifestPath).json();
    raw.protobuf.methods["observation-points"] = "chrona.author.v1.WorkspaceService/Other";
    const file = join(root, "module.json");
    await Bun.write(file, JSON.stringify(raw));
    await expect(previewTools(file)).rejects.toThrow(/method mapping must match the tool method/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("preview rejects inline methods in v1", async () => {
  const root = await mkdtemp(join(tmpdir(), "preview-v1-"));
  try {
    const file = join(root, "module.json");
    await Bun.write(file, JSON.stringify({ manifestVersion: 1, tools: [{ name: "observation-points", method }] }));
    await expect(previewTools(file)).rejects.toThrow("Unexpected inline method");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
