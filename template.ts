import { readFileSync } from "node:fs";
import { toolAssets, pageAssets } from "./tool-assets";
import { workspaceSdkNext } from "./workspace-sdk";

export type TemplateInput = { name: string; description: string; variant?: "tool" | "page"; to?: string };
export type TemplateFile = { path: string; content: string; encoding?: "base64" };

function nextSteps(input: TemplateInput) {
  const page = input.variant === "page";
  return [
    ...(!input.to ? ["Write the returned files to the application workspace." + " Decode files marked base64 before writing."] : []),
    page ? "Read AGENTS.md and choose the layout in src/pages.ts. If the Web package is missing or mismatched, obtain the complete approved package before preparing the SDK and building." : "Replace the echo example in proto/, module.config.ts, index.ts and test.ts. Regenerate generated/ with the matching Chrona protobuf generator after changing proto/.",
    ...workspaceSdkNext(page ? ["web"] : []),
    "Run bun test.ts in ../release with the Chrona SDK.",
  ];
}

export function moduleTemplate(input: TemplateInput): { kind: "module-template"; name: string; files: TemplateFile[]; next: string[] } {
  if (input.variant === "page") return pageTemplate(input);
  const assets = toolAssets.map((path): TemplateFile => {
    const url = new URL(`./templates/tool/${path}`, import.meta.url);
    if (path.endsWith(".bin")) return { path, encoding: "base64", content: readFileSync(url).toString("base64") };
    const content = readFileSync(url, "utf8");
    if (path === "package.json" || path === "bun.lock") {
      return { path, content: content.replace('"name": "starter"', `"name": ${JSON.stringify(input.name)}`) };
    }
    return { path, content };
  });
  const config = `import { defineModule } from 'chrona';
import { EchoService } from './generated/ts/chrona/starter/v1/echo_pb';

export default defineModule({
  name: ${JSON.stringify(input.name)},
  version: '0.1.0',
  description: ${JSON.stringify(input.description)},
  tools: {
    execute: {
      method: EchoService.method.execute,
      idempotent: true,
      readOnly: true,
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
      ...assets,
      { path: "index.ts", content: `import type config from './module.config';
import { defineHandlers } from 'chrona';

export default defineHandlers<typeof config>({
  async execute(args) {
    return { text: args.input };
  },
});
` },
      { path: "test.ts", content: `import { strict as assert } from "node:assert";\nimport { startModule } from "chrona/testing";\n\nconst runtime = await startModule("index.ts", { stubs: {} });\ntry {\n  const reply = await runtime.send({ trigger: { kind: "tool", id: "execute", firedAt: new Date().toISOString(), args: { input: "fixture" }, caller: { kind: "owner", via: null } }, now: new Date().toISOString(), params: {} });\n  assert.equal(reply.error, undefined);
  assert.deepEqual(reply.result?.result, { text: "fixture" });\n} finally {\n  await runtime.stop();\n}\n` },
    ],
    next: nextSteps(input),
  };
}

function pageTemplate(input: TemplateInput) {
  const config = `import { defineModule, type Definition } from 'chrona';
import { page } from '@chrona/web-sdk';
import { ChecklistService } from './generated/ts/chrona/checklist/v1/checklist_pb';
import { presentation } from './src/pages';

const base = {
  name: ${JSON.stringify(input.name)},
  version: '0.1.0',
  description: ${JSON.stringify(input.description)},
  data: { schema: 1, storage: { checklist: { kind: 'kv' } } },
  tools: {
    list: { method: ChecklistService.method.list, readOnly: true },
    add: { method: ChecklistService.method.add },
    rename: { method: ChecklistService.method.rename },
    remove: { method: ChecklistService.method.remove },
  },
  build: { tests: ['test.ts'] },
} satisfies Definition;

export default defineModule(base, page({
  entry: 'src/App.tsx', styles: ['src/page.css'],
  title: base.name, description: base.description, icon: 'folder',
  ...presentation,
}));
`;
  return {
    kind: "module-template" as const, name: input.name,
    files: [
      { path: "module.config.ts", content: config },
      ...pageAssets.map((path): TemplateFile => {
        const bytes = readFileSync(new URL(`./templates/page/${path}`, import.meta.url));
        return path.endsWith('.bin') ? { path, encoding: 'base64', content: bytes.toString('base64') }
          : { path, content: bytes.toString('utf8') };
      }),
    ],
    next: nextSteps(input),
  };
}
