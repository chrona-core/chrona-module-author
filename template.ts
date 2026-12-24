import { readFileSync } from "node:fs";
import { planStep, reviewStep } from "./plan";
import { observationReviewStep } from "./observation";

export type TemplateInput = { name: string; description: string; variant?: "tool" | "page" };
export type TemplateFile = { path: string; content: string };

const storageNote = "Declare resources in storage.config.ts and use storage.resource(name, kind) from chrona/storage. Use the secrets APIs for credentials. Explain exceptions such as named documents or specialized stores and how to restore them. Preserve old data. For format upgrades declare data.schema and a root data.migrate script, include its dependencies and test upgrading a prior copy, failure and restart.";
const toolSchemaNote = "Tool schemas in module.config.ts use parameters root type: object, properties and required. Strings allow enum and numbers/integers allow minimum/maximum. Omit root additionalProperties and minLength/maxLength/pattern/default. output is a schema object, allows additionalProperties, and requires each required key in properties.";
const permissionsNote = 'Declare routed application and system calls in uses as "<module>.<tool>", "<module>.*" or "*". Use exact targets when known. chrona.secret() needs secrets.get and chrona.token() needs secrets.token. Add admin: true only for kernel governance tools, which still need matching uses and require approval when enabled. Set agentCallable: false on tools that must stay out of Agent Runs and tool delegation. Omit top-level scopes and keep OAuth scopes in their credential declarations.';

function submitStep(name: string) {
  return `Call author.submit with item {name: "${name}", dir: <absolute Git checkout>, commit: <full lowercase commit ID>, intent: {changes: [...], preserves: [...]}}. Include the declarations and every listed input in the commit. Omit material and keep the request key and receipt.`;
}
function declarations(manifest: object, page = false) {
  const common = ["package.json", "bun.lock"];
  const shared = page ? ["src/checklist.ts", "src/pages.ts"] : [];
  const steps: object[] = ["index.ts", "test.ts"].map(entry => ({ type: "bun", entry, inputs: [...common, entry, ...shared],
    outputs: [entry], target: process.platform + "-" + process.arch, toolchain: Bun.version }));
  if (page) steps.push({ type: "page", entry: "src/App.tsx", inputs: [...common, "src/App.tsx", "src/Workspace.tsx", "src/checklist.ts"],
    outputs: ["dist/page.js"], target: "browser", toolchain: Bun.version, sha256: "39f8f76b7eeb6e0237117c8af563b48ed3dab648546980a467b249186416d5a8" });
  return [
    { path: "module.config.ts", content: `export const moduleConfig = ${JSON.stringify(manifest, null, 2)};\n` },
    { path: "build.config.ts", content: `export const buildConfig = ${JSON.stringify({ steps }, null, 2)};\n` },
  ];
}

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
      ...declarations(manifest),
      { path: "package.json", content: JSON.stringify({ name: input.name, private: true }) + "\n" },
      { path: "bun.lock", content: JSON.stringify({ lockfileVersion: 2, configVersion: 1, workspaces: { "": { name: input.name } }, packages: {} }) + "\n" },
      { path: "index.ts", content: `import { on } from "chrona";\n\non("tool", async event => {\n  if (event.id !== "execute") throw new Error("Unknown tool");\n  // Replace this example with the planned tool contract and complete archetype baseline.\n  return { result: { json: JSON.stringify({ input: event.args.input }) } };\n});\n` },
      { path: "test.ts", content: `import { strict as assert } from "node:assert";\nimport { startModule } from "chrona/testing";\n\nconst runtime = await startModule("index.ts", { stubs: {} });\ntry {\n  const reply = await runtime.send({ trigger: { kind: "tool", id: "execute", firedAt: new Date().toISOString(), args: { input: "fixture" }, caller: { kind: "owner", via: null } }, now: new Date().toISOString(), params: {} });\n  assert.equal(reply.error, undefined);
  assert.deepEqual(reply.result?.result, { json: JSON.stringify({ input: "fixture" }) });\n} finally {\n  await runtime.stop();\n}\n` },
    ],
    next: [planStep, storageNote,
      "Write the returned files to the application workspace. Replace the echo, example schema and fixture assertions with the requested actions and expected results. Do not register a page for a headless tool.",
      toolSchemaNote, permissionsNote, observationReviewStep,
      "Run chrona package prepare . --cache ../cache and chrona package build . ../release --cache ../cache. In the output directory run bun test.ts with the Chrona SDK.", reviewStep, submitStep(input.name)],
  };
}

const pageFiles = [
  ".gitignore", "AGENTS.md", "README.md", "storage.config.ts", "bun.lock", "index.ts", "package.json", "preview.ts",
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
      ...declarations(manifest, true),
      ...pageFiles.map(path => ({ path, content: readFileSync(new URL(`./templates/page/${path}`, import.meta.url), "utf8") })),
    ],
    next: [
      planStep, storageNote,
      "Write the returned files to the application workspace. Choose document or workspace in src/pages.ts. Enable the read-only workspace.sidebar only when requested. Use web.catalog and compose @chrona/web-ui components. Replace checklist examples in the UI, tools, storage and tests with the requested domain. When both Chat and Web are requested, use the same data and verify a change through one is visible through the other.",
      toolSchemaNote, permissionsNote, observationReviewStep,
      "Run chrona package prepare . --cache ../cache and chrona package build . ../release --cache ../cache --web-sdk .chrona/web-ui/build-page.js. In the output directory run bun test.ts with the Chrona SDK.",
      "Optional local debugging with preview.ts or browser screenshots. For preview, point CHRONA_WEB_ASSETS to matching built Web assets and run bun run dev.",
      reviewStep,
      submitStep(input.name),
    ],
  };
}
