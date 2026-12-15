# Chrona 页面模板

零自定义 CSS 的双语列表管理黄金样板（`src/App.tsx`），直接组合 `@chrona/web-ui` 的吸顶 `PageHeader`、`FilterBar`、`SectionPanel`、`ItemRow`（单主操作 + `⋯` 菜单）与 `Dialog`。

在 `src/pages.ts` 中选择布局。默认 `layout = 'document'`，改为 `'workspace'` 即可使用带列表导航和详情的工作台。两种布局共用增删改、筛选和提示。只有工作台可打开其他应用的扩展。

如需向其他应用提供只读清单，将 `provideSidebar` 设为 `true`。预览和实际激活共用登记定义。单应用预览会排除自己的扩展，联调时在另一个工作台中打开摘要。更改配置后重新构建并重启预览。

- 使用活动 Web 的 `web.catalog` 和 `AGENTS.md` 选择布局并实现页面。
- 运行 `bun install --frozen-lockfile`、`bun run build` 和 `bun test.ts`。工作区 `.chrona/` 提供与宿主及 Web 版本匹配的构建器和类型声明。
- 调用 `author.submit` 提交选定的源码和制品 `dist/page.js`。
- 可选本地调试使用 `preview.ts` 或浏览器截图。预览时将 `CHRONA_WEB_ASSETS` 指向匹配版本的 Web 构建目录并运行 `bun run dev`。
