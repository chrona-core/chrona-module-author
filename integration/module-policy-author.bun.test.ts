import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { KERNEL_MODULE_NAMES, LOCAL_CAPABILITY_NAMES, loadModuleProtobuf, moduleManifestSchema } from "@chrona/contracts/steward";
import { name as moduleName } from "../contracts";
import { previewMaterials } from "../templates/page/preview-tools";

const manifestPath = join(process.env.CHRONA_TEST_RELEASE ?? join(import.meta.dirname, "../../release"), "author/module.json");

test("[AUTHOR-016] Author rejects every identity reserved by the current kernel", () => {
  for (const reserved of [...KERNEL_MODULE_NAMES, ...LOCAL_CAPABILITY_NAMES]) {
    expect(() => moduleName(reserved)).toThrow("Reserved module name.");
    expect(moduleName(`${reserved}-app`)).toBe(`${reserved}-app`);
  }
});

test("[AUTHOR-016] Author publishes only foreground authoring tools for general agent discovery", async () => {
  const manifest = moduleManifestSchema.parse(JSON.parse(await readFile(manifestPath, "utf8")));
  expect(manifest.admin).toBe(true);
  expect([...manifest.uses].sort()).toEqual(["agent.skill-set", "chat.proposal-context", "chat.proposal-saved", "modules.*", "qq.observation-points", "web.catalog", "workspace-local.calls"]);
  const contracts = loadModuleProtobuf(manifest, await previewMaterials(dirname(manifestPath), manifest.protobuf!.id));
  for (const tool of manifest.tools) {
    const methods = manifest.protobuf!.methods;
    expect(contracts?.method(methods[tool.name]!).output).toBeDefined();
    expect(tool.method).toBe(methods[tool.name]);
  }
  expect(manifest.tools.filter(tool => tool.agentCallable !== false && tool.agentTool !== false).map(tool => tool.name).sort())
    .toEqual(["checkout", "deliver", "plan", "proposal", "proposals", "revise", "template", "validate", "validation-report"]);
  expect(manifest.tools.find(tool => tool.name === "validation-report")).toMatchObject({ readOnly: true, visibility: ["owner"] });
  expect(manifest.tools.find(tool => tool.name === "build")).toMatchObject({ agentCallable: false });
});
