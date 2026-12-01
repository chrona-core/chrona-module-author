# Chrona 应用页面开发规范（Agent 必读）

应用页面默认**零私有 CSS**，直接组合 `@chrona/web-ui` 的高阶槽位组件；`buildChronaPage` 只产出 `dist/page.js`（特殊图表或复杂多栏工作区如确需 CSS 须 `<= 6 KiB`、禁 `<12px` 字号、禁硬编码颜色）。

## 两套前台页面骨架

1. **列表管理页（`layout: "document"`，默认模板 `src/App.tsx`）**
   - `PageShell` → `PageHeader`（默认 sticky 吸顶，右侧放唯一主操作，底部挂 `FilterBar`）→ `SectionPanel flush` → `ItemRow`（右侧最多 1 个主按钮，删除/重命名等收进 `menuItems` `⋯` 菜单并配 `useConfirmation`）。
   - 动态通知/日志等长列表必须使用 `BoundedList`（默认展示前 5 条，点按展开或抽屉看全部），空状态/正常状态用单行 `StatusBanner`，严禁空洞大卡片。
2. **分栏工作台页（`layout: "workspace"`）**
   - `SplitWorkspace`（左侧 `ScrollArea` + `ActionOption compact` 列表；右侧 `WorkspaceHeader` + 可选 `ViewTabs` + `ScrollArea follow` + 底部固定 `Composer`）。

`web.page-set` 只登记用户可以启动的前台工作页。模块级基础设置通过模块清单中的 `settings` 工具声明，设置 `visibility: ["owner"]` 并返回标准声明式设置。前台业务配置仍可在工作页内组合 `SettingsForm` 和 `SettingRow`。

## 验证门禁

- 真实浏览器核对 `1440×900`、`1024×768`、`390×844`（中英文、深浅色）：零横向溢出、全部可见字号 `>= 12px`、主操作吸顶可达。
