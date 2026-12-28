import { readFileSync } from "node:fs";

export type TemplateInput = { name: string; description: string; variant?: "tool" | "page"; to?: string };
export type TemplateFile = { path: string; content: string };

function nextSteps(input: TemplateInput) {
  const page = input.variant === "page";
  return [
    ...(!input.to ? ["Write the returned files to the application workspace."] : []),
    page ? "Read AGENTS.md; choose the layout in src/pages.ts." : "Replace the echo example in module.config.ts, index.ts and test.ts.",
    "chrona package prepare . --cache ../cache",
    "chrona package build . ../release --cache ../cache" + (page ? " --web-sdk .chrona/web-ui/build-page.js" : ""),
    "Run bun test.ts in ../release with the Chrona SDK.",
  ];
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
    next: nextSteps(input),
  };
}

const pageFiles = [
  ".gitignore", "AGENTS.md", "README.md", "bun.lock", "index.ts", "package.json", "preview.ts",
  "src/App.tsx", "src/checklist.ts", "src/pages.ts", "src/Workspace.tsx", "test.ts",
];

function pageTemplate(input: TemplateInput) {
  // Web page metadata is shorter than the full module description.
  const description = input.description.slice(0, 160).replace(/[\uD800-\uDBFF]$/, "");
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
    description: ${JSON.stringify(description)}, icon: 'folder', registrations,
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
    next: [...nextSteps(input), ...(description !== input.description
      ? ["Web page description shortened to fit 160 UTF-16 units. Review page.description; the full module description is in module.config.ts."] : [])],
  };
}
