# Chrona 页面模板

零自定义 CSS 的双语列表管理黄金样板（`src/App.tsx`），直接组合 `@chrona/web-ui` 的吸顶 `PageHeader`、`FilterBar`、`SectionPanel`、`ItemRow`（单主操作 + `⋯` 菜单）与 `Dialog`。

- 先读活动 Web 的 `catalog` 与 `AGENTS.md` 中的三套标准骨架（列表管理 / 分栏工作台 / 吸底设置表单）。
- 运行 `bun install --frozen-lockfile`、`bun run build` 和 `bun test.ts`。工作区 `.chrona/` 自动提供与当前宿主及 Web 版本锁定的 `chrona` 与 `@chrona/web-ui` 构建器和类型声明。
- 将 `CHRONA_WEB_ASSETS` 指向匹配版本的 Web 构建目录，运行 `bun run dev` 在本机预览。
- 在真实注册页核对中英、深浅主题及 `1440×900`、`1024×768`、`390×844`，提交时将 `dist/page.js` 声明为制品。
