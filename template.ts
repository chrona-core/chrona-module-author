import { readFileSync } from "node:fs";
import { planStep, reviewStep } from "./plan";
import { observationReviewStep } from "./observation";

export type TemplateInput = { name: string; description: string; variant?: "tool" | "page" };
export type TemplateFile = { path: string; content: string };

const storageNote = "Consult .chrona/chrona/sdk.d.ts for signatures and .chrona/chrona-runtime/build-contract.md for build or delivery details when available. Keep host SDKs out of package.json and .chrona/ out of Git. Declare resources in the data.storage field of defineModule in module.config.ts and use storage.resource(name, kind) from chrona/storage. Use the secrets APIs for credentials. Explain exceptions such as named documents or specialized stores and how to restore them. Preserve old data. For format upgrades declare data.schema and a root data.migrate script, include its dependencies and test upgrading a prior copy, failure and restart.";
const toolNote = "Use module.config.ts as the single declaration. Define tools with Zod input and output, import config as a type and return results directly from defineHandlers<typeof config> in index.ts. Update readOnly and idempotent to match actual effects. Declare settings by key with a Zod schema and default, title and apply (reload, restart or next-task); read ctx.params in handlers. List tests in build.tests. Never hand-edit generated module.json or meta.json.";
const permissionsNote = 'Declare routed application and system calls in dependencies or permissions.uses as "<module>.<tool>", "<module>.*" or "*". Use exact targets when known. chrona.secret() needs secrets.get and chrona.token() needs secrets.token. Add permissions.admin: true only for kernel governance tools, which still need matching uses and require approval when enabled. Set agent: "never" on tools that must stay out of Agent Runs and tool delegation. Omit top-level scopes and keep OAuth scopes in their credential declarations.';

function submitStep(name: string) {
  return `Foreground Git delivery: Call author.submit with item {name: "${name}", dir: <absolute Git checkout>, commit: <full lowercase commit ID>, intent: {changes: [...], preserves: [...]}}. Include module.config.ts and all source files, assets and locked inputs in the commit. Omit material. Keep the request key; use author.receipt if uncertain. Report the actual status, not activation on submission. For coordinated Mind delivery, follow the stage instructions instead.`;
}

export function moduleTemplate(input: TemplateInput): { kind: "module-template"; name: string; files: TemplateFile[]; next: string[] } {
  if (input.variant === "page") return pageTemplate(input);
  const devDependencies = { zod: "4.6.7" };
  const config = `import { defineModule } from 'chrona';
import { z } from 'zod';

export default defineModule({
  name: ${JSON.stringify(input.name)},
  version: '0.1.0',
  description: ${JSON.stringify(input.description)},
  tools: {
    execute: {
      description: 'Echo the input as JSON.',
      idempotent: true,
      readOnly: true,
      input: z.strictObject({ input: z.string() }),
      output: z.strictObject({ json: z.string() }),
    },
  },
  build: { tests: ['test.ts'] },
});
`;
  return {
    kind: "module-template",
    name: input.name,
    files: [
      { path: ".gitignore", content: "node_modules/\ndist/\n.chrona/\nbunfig.toml\ntsconfig.json\n" },
      { path: "module.config.ts", content: config },
      { path: "package.json", content: JSON.stringify({ name: input.name, private: true, devDependencies }, null, 2) + "\n" },
      { path: "bun.lock", content: JSON.stringify({
        lockfileVersion: 2, configVersion: 1, workspaces: { "": { name: input.name, devDependencies } },
        packages: { zod: ["zod@4.6.7", "", {}, "sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg=="] },
      }, null, 2) + "\n" },
      { path: "index.ts", content: `import type config from './module.config';
import { defineHandlers } from 'chrona';

export default defineHandlers<typeof config>({
  async execute(args, ctx) {
    return { json: JSON.stringify(args) };
  },
});
` },
      { path: "test.ts", content: `import { strict as assert } from "node:assert";\nimport { startModule } from "chrona/testing";\n\nconst runtime = await startModule("index.ts", { stubs: {} });\ntry {\n  const reply = await runtime.send({ trigger: { kind: "tool", id: "execute", firedAt: new Date().toISOString(), args: { input: "fixture" }, caller: { kind: "owner", via: null } }, now: new Date().toISOString(), params: {} });\n  assert.equal(reply.error, undefined);
  assert.deepEqual(reply.result?.result, { json: JSON.stringify({ input: "fixture" }) });\n} finally {\n  await runtime.stop();\n}\n` },
    ],
    next: [planStep, storageNote,
      "Write the returned files to the application workspace. Replace the echo, example schema and fixture assertions with the requested actions and expected results. Do not register a page for a headless tool.",
      toolNote, permissionsNote, observationReviewStep,
      "Run chrona package prepare . --cache ../cache and chrona package build . ../release --cache ../cache. In the output directory run bun test.ts with the Chrona SDK.", reviewStep, submitStep(input.name)],
  };
}

const pageFiles = [
  ".gitignore", "AGENTS.md", "README.md", "bun.lock", "index.ts", "package.json", "preview.ts",
  "src/App.tsx", "src/checklist.ts", "src/pages.ts", "src/Workspace.tsx", "test.ts",
];

function pageTemplate(input: TemplateInput) {
  const config = `import { defineModule } from 'chrona';
import { z } from 'zod';
import { registrations } from './src/pages';

const item = z.strictObject({ id: z.string(), title: z.string() });
const output = z.strictObject({ items: z.array(item) });

export default defineModule({
  name: ${JSON.stringify(input.name)},
  version: '0.1.0',
  description: ${JSON.stringify(input.description)},
  dependencies: { 'web.pages': { version: '^1.0.0' } },
  data: { schema: 1, storage: { checklist: { kind: 'kv' } } },
  tools: {
    list: { description: 'List checklist items.', readOnly: true, input: z.strictObject({}), output },
    add: { description: 'Add a checklist item using a stable item ID.', input: item, output },
    rename: { description: 'Rename a checklist item.', input: item, output },
    remove: { description: 'Remove a checklist item.', input: z.strictObject({ id: z.string() }), output },
  },
  page: {
    entry: 'src/App.tsx', title: ${JSON.stringify(input.name)},
    description: ${JSON.stringify(input.description.slice(0, 160))}, icon: 'folder', registrations,
  },
  build: { tests: ['test.ts'] },
});
`;
  return {
    kind: "module-template" as const, name: input.name,
    files: [
      { path: "module.config.ts", content: config },
      ...pageFiles.map(path => ({ path, content: readFileSync(new URL(`./templates/page/${path}`, import.meta.url), "utf8") })),
    ],
    next: [
      planStep, storageNote,
      "Write the returned files to the application workspace. Choose document or workspace in src/pages.ts. Enable the read-only workspace.sidebar only when requested. Read AGENTS.md and web.catalog; compose @chrona/web-ui components. Replace checklist examples in the UI, tools, storage and tests with the requested domain. When both Chat and Web are requested, use the same data and verify a change through one is visible through the other.",
      toolNote, permissionsNote, observationReviewStep,
      "Run chrona package prepare . --cache ../cache and chrona package build . ../release --cache ../cache --web-sdk .chrona/web-ui/build-page.js. In the output directory run bun test.ts with the Chrona SDK.",
      "Optional local debugging with preview.ts or browser screenshots. For preview, point CHRONA_WEB_ASSETS to matching built Web assets and run bun run dev.",
      reviewStep,
      submitStep(input.name),
    ],
  };
}
