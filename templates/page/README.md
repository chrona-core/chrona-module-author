# Chrona 页面模板

零自定义 CSS 的双语列表管理黄金样板（`src/App.tsx`），直接组合 `@chrona/web-ui` 的吸顶 `PageHeader`、`FilterBar`、`SectionPanel`、`ItemRow`（单主操作 + `⋯` 菜单）与 `Dialog`。

- 使用活动 Web 的 `web.catalog` 和 `AGENTS.md` 选择布局并实现页面。
- 运行 `bun install --frozen-lockfile`、`bun run build` 和 `bun test.ts`。工作区 `.chrona/` 提供与宿主及 Web 版本匹配的构建器和类型声明。
- 调用 `author.submit` 提交选定的源码和制品 `dist/page.js`。
- 可选本地调试使用 `preview.ts` 或浏览器截图。预览时将 `CHRONA_WEB_ASSETS` 指向匹配版本的 Web 构建目录并运行 `bun run dev`。
