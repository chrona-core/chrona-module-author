import { readFileSync } from "node:fs";
import { planStep, reviewStep } from "./plan";
import { observationReviewStep } from "./observation";

export type TemplateInput = { name: string; description: string; variant?: "tool" | "page" };
export type TemplateFile = { path: string; content: string };

const storageNote = "For new Bun persistence use chrona/storage by default: storage.kv for JSON, storage.sqlite for transactions, storage.blob for opaque attachments (declare content: true). Use the secrets APIs for credentials. Explain exceptions such as named documents or specialized stores and how to restore them. Preserve old data. For format upgrades declare data.schema and a root data.migrate script, include its dependencies and test upgrading a prior copy, failure and restart.";
const toolSchemaNote = "Tool schemas in module.json use parameters root type: object, properties and required. Strings allow enum and numbers/integers allow minimum/maximum. Omit root additionalProperties and minLength/maxLength/pattern/default. output is a schema object, allows additionalProperties, and requires each required key in properties.";
const permissionsNote = 'Declare routed application and system calls in uses as "<module>.<tool>", "<module>.*" or "*". Use exact targets when known. chrona.secret() needs secrets.get and chrona.token() needs secrets.token. Add admin: true only for kernel governance tools, which still need matching uses and require approval when enabled. Set agentCallable: false on tools that must stay out of Agent Runs and tool delegation. Omit top-level scopes and keep OAuth scopes in their credential declarations.';

function submitStep(name: string) {
  return `Call author.submit. Set item to {name: "${name}", dir: "sources/${name}", intent: {changes: [...], preserves: [...]}} and material to {from: <absolute workspace directory>, source: [<relative file paths>], artifacts: [], build: {commands, toolchain, target}}. Author derives the request key when omitted.`;
}

const gitSubmitStep = "For Git delivery, select a full lowercase Git commit ID. Call author.submit with item.commit, use the absolute checkout directory as item.dir, and omit material. Keep the requestKey and receipt. For page bundles, commit a chrona-material.json with the source and artifact selections and build recipe required by the host SDK.";

export function moduleTemplate(input: TemplateInput): { kind: "module-template"; name: string; files: TemplateFile[]; next: string[] } {
  if (input.variant === "page") return pageTemplate(input);
  const manifest = {
    manifestVersion: 1, version: "0.1.0",
    name: input.name,
    description: input.description,
    entry: "index.ts",
    uses: [],
    tools: [{
      name: "execute",
      description: "Replace this description with the module's first real user action.",
      visibility: ["owner"],
      idempotent: true,
      parameters: { type: "object", properties: { input: { type: "string" } }, required: ["input"] },
      output: { type: "object", properties: { json: { type: "string" } }, required: ["json"], additionalProperties: false },
    }],
    effects: [],
    tests: ["test.ts"],
  };
  return {
    kind: "module-template",
    name: input.name,
    files: [
      { path: ".gitignore", content: "node_modules/\ndist/\n.chrona/\nbunfig.toml\ntsconfig.json\n" },
      { path: "module.json", content: `${JSON.stringify(manifest, null, 2)}\n` },
      { path: "index.ts", content: `import { on } from "chrona";\n\non("tool", async event => {\n  if (event.id !== "execute") throw new Error("Unknown tool");\n  // Replace this example with the planned tool contract and complete archetype baseline.\n  return { result: { json: JSON.stringify({ input: event.args.input }) } };\n});\n` },
      { path: "test.ts", content: `import { strict as assert } from "node:assert";\nimport { startModule } from "chrona/testing";\n\nconst runtime = await startModule("index.ts", { stubs: {} });\ntry {\n  const reply = await runtime.send({ trigger: { kind: "tool", id: "execute", firedAt: new Date().toISOString(), args: { input: "fixture" }, caller: { kind: "owner", via: null } }, now: new Date().toISOString(), params: {} });\n  assert.equal(reply.error, undefined);
  assert.deepEqual(reply.result?.result, { json: JSON.stringify({ input: "fixture" }) });\n} finally {\n  await runtime.stop();\n}\n` },
    ],
    next: [planStep, storageNote,
      "Write the returned files to the application workspace. Replace the echo, example schema and fixture assertions with the requested actions and expected results. Do not register a page for a headless tool.",
      toolSchemaNote, permissionsNote, observationReviewStep,
      "Run bun test.ts.", reviewStep, submitStep(input.name), gitSubmitStep],
  };
}

const pageFiles = [
  ".gitignore", "AGENTS.md", "README.md", "build.ts", "bun.lock", "index.ts", "package.json", "preview.ts",
  "src/App.tsx", "src/checklist.ts", "src/pages.ts", "src/Workspace.tsx", "test.ts",
];

function pageTemplate(input: TemplateInput) {
  const output = {
    type: "object", required: ["items"], additionalProperties: false,
    properties: { items: { type: "array", items: {
      type: "object", required: ["id", "title"], additionalProperties: false,
      properties: { id: { type: "string" }, title: { type: "string" } },
    } } },
  };
  const manifest = {
    manifestVersion: 1, version: "0.1.0", requires: { "kernel.lifecycle": "^1.1.0", "web.pages": "^1.0.0" },
    name: input.name, description: input.description, entry: "index.ts", register: true, registrationKeys: { "web.page-set": ["main"] },
    uses: ["web.page-set"], effects: [], data: { schema: 1 }, tests: ["test.ts"],
    tools: [
      { name: "list", description: "List checklist items.", fields: [] },
      { name: "add", description: "Add a checklist item using a stable item ID.", fields: ["id", "title"] },
      { name: "rename", description: "Rename a checklist item.", fields: ["id", "title"] },
      { name: "remove", description: "Remove a checklist item.", fields: ["id"] },
    ].map(({ name, description, fields }) => ({ name, description, visibility: ["owner"],
      ...(name === "list" ? { readOnly: true } : {}),
      parameters: { type: "object", properties: Object.fromEntries(fields.map(field => [field, { type: "string" }])), required: fields },
      output,
    })),
  };
  return {
    kind: "module-template" as const, name: input.name,
    files: [
      { path: "module.json", content: `${JSON.stringify(manifest, null, 2)}\n` },
      ...pageFiles.map(path => ({ path, content: readFileSync(new URL(`./templates/page/${path}`, import.meta.url), "utf8") })),
    ],
    next: [
      planStep, storageNote,
      "Write the returned files to the application workspace. Choose document or workspace in src/pages.ts. Enable the read-only workspace.sidebar only when requested. Use web.catalog and compose @chrona/web-ui components. Replace checklist examples in the UI, tools, storage and tests with the requested domain. When both Chat and Web are requested, use the same data and verify a change through one is visible through the other.",
      toolSchemaNote, permissionsNote, observationReviewStep,
      "Run bun install --frozen-lockfile, bun run build and bun test.ts.",
      "Optional local debugging with preview.ts or browser screenshots. For preview, point CHRONA_WEB_ASSETS to matching built Web assets and run bun run dev.",
      reviewStep,
      `${submitStep(input.name)} Include {path: "dist/page.js"} in material.artifacts.`,
      gitSubmitStep,
    ],
  };
}
