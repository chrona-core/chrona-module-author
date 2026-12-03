# Chrona 应用页面开发规范（Agent 必读）

应用页面默认**零私有 CSS**，直接组合 `@chrona/web-ui` 的高阶槽位组件；`buildChronaPage` 只产出 `dist/page.js`（特殊图表或复杂多栏工作区如确需 CSS 须 `<= 64 KiB`，主题色优先使用语义变量）。

## 两套前台页面骨架

1. **列表管理页（`layout: "document"`，默认模板 `src/App.tsx`）**
   - `PageShell` → `PageHeader`（默认 sticky 吸顶，右侧放唯一主操作，底部挂 `FilterBar`）→ `SectionPanel flush` → `ItemRow`（右侧最多 1 个主按钮，删除/重命名等收进 `menuItems` `⋯` 菜单并配 `useConfirmation`）。
   - 动态通知/日志等长列表必须使用 `BoundedList`（默认展示前 5 条，点按展开或抽屉看全部），空状态/正常状态用单行 `StatusBanner`，严禁空洞大卡片。
2. **分栏工作台页（`layout: "workspace"`）**
   - `SplitWorkspace`（左侧 `ScrollArea` + `ActionOption compact` 列表；右侧 `WorkspaceHeader` + 可选 `ViewTabs` + `ScrollArea follow` + 底部固定 `Composer`）。

`web.page-set` 只登记用户可以启动的前台工作页。模块级基础设置通过模块清单中的 `settings` 工具声明，设置 `visibility: ["owner"]` 并返回标准声明式设置。前台业务配置仍可在工作页内组合 `SettingsForm` 和 `SettingRow`。

模块设置可以在同一张表单声明普通字段和 `kind: "secret"` 字段。例如 `{"key":"apiKey","kind":"secret","label":"API key","secretName":"example_api","secretField":"apiKey","configured":false}`。将 `example_api` 列入 `module.json` 的 `secrets`。Web 先写凭据，再把普通字段提交给 `settings`，`configured` 从模块可读取的非敏感状态生成。

多账号表单使用 `collection.secretBinding`，例如 `{"secretName":"example_imap","fieldFromItemKey":true,"inputLabel":"IMAP password","requiredOnCreate":true,"when":{"field":"auth","equals":"password"}}`。账号行通过 `_secretConfigured` 标记已有的密码。需要独立凭据字段时，`validate` 返回 `credentialField`，账号行通过 `_secretField` 指明清理时所用的同一个字段。OAuth 可声明 `oauthBinding`，例如 `{"secretName":"example_google","provider":"google","scopes":["https://mail.google.com/"],"accountFromItemKey":true,"when":{"field":"auth","equals":"oauth"}}`。Provider 和 scopes 须与批准的模块清单一致。账号行可用 `_oauthReady` 表示是否能发起授权，用 `_oauthAccount` 绑定账号的独立授权标识。

完全接管一组凭据时，把它列入 `managedCredentials`。需要在写凭据前校验业务字段的 Section 或 Collection 可声明 `validate: true`，由模块用同一业务逻辑处理 `{"action":"validate","input":{...}}`，返回 `{ok,message}`。凭据值不进入 `settings` 的参数或结果。

## 验证门禁

- 真实浏览器核对 `1440×900`、`1024×768`、`390×844`（中英文、深浅色）：零横向溢出、全部可见字号 `>= 12px`、主操作吸顶可达。
