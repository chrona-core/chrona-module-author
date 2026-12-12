# Chrona 应用页面开发规范（Agent 必读）

应用页面优先组合 `@chrona/web-ui` 的高阶槽位组件。模块可用 `buildChronaPage({ entry, module, css })` 构建自身作用域内的布局 CSS，使用语义主题变量。构建生成 `dist/page.js` 和可选的 `dist/page.css`，自写 CSS 上限为 64 KiB。共享浮层继承模块容器。

## 两套前台页面骨架

1. **列表管理页（`layout: "document"`，默认模板 `src/App.tsx`）**
   - `PageShell` → `PageHeader`（默认 sticky 吸顶，右侧放唯一主操作，底部挂 `FilterBar`）→ `SectionPanel flush` → `ItemRow`（右侧最多 1 个主按钮，删除/重命名等收进 `menuItems` `⋯` 菜单并配 `useConfirmation`）。
   - 动态通知/日志等长列表必须使用 `BoundedList`（默认展示前 5 条，点按展开或抽屉看全部），空状态/正常状态用单行 `StatusBanner`，严禁空洞大卡片。
2. **分栏工作台页（`layout: "workspace"`）**
   - `SplitWorkspace`（左侧 `ScrollArea` + `ActionOption compact` 列表；右侧 `WorkspaceHeader` + 可选 `ViewTabs` + `ScrollArea follow` + 底部固定 `Composer`）。

`module.json` 的 `uses` 声明应用和系统工具调用，支持 `<module>.<tool>`、`<module>.*` 和 `*`。已知目标时优先精确声明。模板已声明 `web.page-set`。使用 `chrona.secret()` 或 `chrona.token()` 时，分别声明 `secrets.get` 或 `secrets.token`。调用内核治理工具还需 `admin: true`，首次启用需要审批。工具可用 `agentCallable: false` 禁止 Agent Run 调用与工具委托。OAuth 继续在凭据定义中声明 `scopes`。

`web.page-set` 只登记用户可以启动的前台工作页。模块级基础设置通过模块清单中的 `settings` 工具声明，设置 `visibility: ["owner"]` 并返回标准声明式设置。前台业务配置仍可在工作页内组合 `SettingsForm` 和 `SettingRow`。

模块设置可以在同一张表单声明普通字段和 `kind: "secret"` 字段。例如 `{"key":"apiKey","kind":"secret","label":"API key","secretName":"example_api","secretField":"apiKey","configured":false}`。将 `example_api` 列入 `module.json` 的 `secrets`。Web 先写凭据，再把普通字段提交给 `settings`，`configured` 从模块可读取的非敏感状态生成。

多账号表单使用 `collection.secretBinding`，例如 `{"secretName":"example_imap","fieldFromItemKey":true,"inputLabel":"IMAP password","requiredOnCreate":true,"when":{"field":"auth","equals":"password"}}`。账号行通过 `_secretConfigured` 标记已有的密码。需要独立凭据字段时，`validate` 返回 `credentialField`，账号行通过 `_secretField` 指明清理时所用的同一个字段。OAuth 可声明 `oauthBinding`，例如 `{"secretName":"example_google","provider":"google","scopes":["https://mail.google.com/"],"accountFromItemKey":true,"when":{"field":"auth","equals":"oauth"}}`。Provider 和 scopes 须与批准的模块清单一致。账号行可用 `_oauthReady` 表示是否能发起授权，用 `_oauthAccount` 绑定账号的独立授权标识。

完全接管一组凭据时，把它列入 `managedCredentials`。需要在写凭据前校验业务字段的 Section 或 Collection 可声明 `validate: true`，由模块用同一业务逻辑处理 `{"action":"validate","input":{...}}`，返回 `{ok,message}`。凭据值不进入 `settings` 的参数或结果。

## 构建与提交

- 运行 `bun run build` 和 `bun test.ts`，然后用 `author.submit` 提交选定源码和制品 `dist/page.js` 及生成的 `dist/page.css`。
- `preview.ts` 和浏览器截图可用于本地布局调试，例如检查手机视口的主操作和横向溢出。
