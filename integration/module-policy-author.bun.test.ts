import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { candidateReceiptSchema, compileModuleOutput, loadModuleProtobuf, moduleManifestSchema } from "@chrona/contracts/steward";
import { previewMaterials } from "../templates/page/preview-tools";
import fc from "fast-check";
import { authorTool, type AuthorContext } from "../workflow";

const manifestPath = join(process.env.CHRONA_TEST_RELEASE ?? join(import.meta.dirname, "../../release"), "author/module.json");

test("[AUTHOR-016] Author publishes only foreground authoring tools for general agent discovery", async () => {
  const manifest = moduleManifestSchema.parse(JSON.parse(await readFile(manifestPath, "utf8")));
  expect(manifest.admin).toBe(true);
  expect([...manifest.uses].sort()).toEqual(["agent.skill-set", "chat.proposal-context", "chat.proposal-saved", "modules.*", "qq.observation-points", "web.catalog", "workspace-local.calls"]);
  const contracts = loadModuleProtobuf(manifest, await previewMaterials(dirname(manifestPath), manifest.protobuf!.id));
  for (const tool of manifest.tools) {
    const methods = manifest.protobuf!.methods;
    if (Object.hasOwn(methods, tool.name)) expect(contracts?.method(methods[tool.name]!).output).toBeDefined();
    else expect(tool.output).toBeDefined();
  }
  expect(manifest.tools.filter(tool => tool.agentCallable !== false && tool.agentTool !== false).map(tool => tool.name).sort())
    .toEqual(["checkout", "deliver", "plan", "proposal", "proposals", "receipt", "restore", "revise", "template", "validate", "validation-report"]);
  expect(manifest.tools.find(tool => tool.name === "validation-report")).toMatchObject({ readOnly: true, visibility: ["owner"] });
  expect(manifest.tools.find(tool => tool.name === "build")).toMatchObject({ agentCallable: false });
});

test("Author receipt forwarding preserves generated candidate states through the declared JSON output", async () => {
  const manifest = moduleManifestSchema.parse(await Bun.file(manifestPath).json());
  const output = compileModuleOutput(manifest.tools.find(tool => tool.name === "receipt")!.output!);
  const id = fc.stringMatching(/^[a-z0-9]{1,40}$/);
  const hash = fc.stringMatching(/^[a-f0-9]{64}$/);
  const state = fc.constantFrom("submitted", "pending_approval", "approved", "rejected");
  await fc.assert(fc.asyncProperty(fc.record({ receiptId: id, admissionId: id, requestKey: id, state,
    submitter: fc.record({ moduleId: id, hash }), moduleId: id, versionId: id, hash, expectedActiveHash: fc.option(hash),
    approvalId: id, selected: fc.boolean() }), async generated => {
    const { moduleId, versionId, hash, expectedActiveHash, selected, ...receipt } = generated;
    const status = { submitted: "building", pending_approval: "pending_review", approved: "approved", rejected: "rejected" }[receipt.state];
    const exact = { ...receipt, approvalId: receipt.state === "submitted" ? null : receipt.approvalId,
      member: { name: "sample", moduleId, versionId, hash, materialDigest: hash, expectedActiveHash, status,
        selected: receipt.state === "approved" && selected } };
    const context: AuthorContext = { self: receipt.submitter,
      get files(): never { throw new Error("Receipt lookup must not inspect local files"); },
      async call(target, args, options) {
        expect({ target, args, options }).toEqual({ target: "modules.receipt", args: { admissionId: receipt.admissionId, key: receipt.requestKey }, options: undefined });
        return exact;
      },
    };
    const forwarded = await authorTool(context, "receipt", { admissionId: receipt.admissionId, requestKey: receipt.requestKey }, { kind: "owner" });
    const decoded = JSON.parse(JSON.stringify(forwarded));
    expect(output.safeParse(decoded).success).toBe(true);
    expect(candidateReceiptSchema.parse(decoded)).toEqual(exact);
  }));
});
