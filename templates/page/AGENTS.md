# Chrona 应用页面开发规范（Agent 必读）

在 `proto/` 定义工具的请求、响应和 RPC 注释。在工程根用匹配的 Chrona Protobuf 生成器运行 `--input proto --out generated`，再追加 `--check` 核对。`module.config.ts` 只绑定生成的 `method`，同步更新处理器、页面、测试和 `generated/`。


应用页面优先组合 `@chrona/web-ui` 的高阶槽位组件。在 `module.config.ts` 的 `page` 中声明 `entry: "src/App.tsx"`，有自定义布局 CSS 时用 `styles` 列出路径并使用语义主题变量。标准构建器调用 `buildChronaPage`。构建生成 `dist/page.js` 和可选的 `dist/page.css`，自写 CSS 上限为 64 KiB。共享浮层继承模块容器。

`host.openSettings?.()` 是可选的轻量偏好入口，只用于开关、数值、枚举、短列表等简单配置。账号管理、授权、连接检查和复杂规则由应用用 `@chrona/web-ui` 在业务页组织，不为这些流程扩展通用抽屉。可按字段嵌入 `ModuleSettings` 复用校验和受控凭据操作；若无需工作页齿轮，在 `settings` 工具返回的视图顶层声明 `pageSettings: false`，不影响系统应用详情。

## 两套前台页面骨架

1. **列表管理页（`layout: "document"`，默认模板 `src/App.tsx`）**
   - `PageShell` → `PageHeader`（默认 sticky 吸顶，右侧放唯一主操作，底部挂 `FilterBar`）→ `SectionPanel flush` → `ItemRow`（右侧最多 1 个主按钮，删除/重命名等收进 `menuItems` `⋯` 菜单并配 `useConfirmation`）。
   - 动态通知/日志等长列表必须使用 `BoundedList`（默认展示前 5 条，点按展开或抽屉看全部），空状态/正常状态用单行 `StatusBanner`，严禁空洞大卡片。
2. **分栏工作台页（`layout: "workspace"`）**
   - 在 `src/pages.ts` 将 `layout` 改为 `'workspace'`。参考 `src/Workspace.tsx`，Web 保留全局导航，应用通过 `SplitWorkspace` 提供第二层导航。左侧用 `ScrollArea` 和 `ActionOption compact`，右侧用 `WorkspaceHeader` 和独立滚动的详情。选择用稳定 ID，筛选或删除后只展示当前列表中的记录。手机点选后进入详情，返回时保留筛选和选择。只有持续追加的消息流才需要 `follow` 和 `Composer`。

## 紧凑布局与扩展

- 沿用共享控件的字号、行高和触控范围，优先减少重复标题、层层卡片和留白。让长名称可换行，主操作保持可达。多栏按可用容器宽度收合。业务详情留在本应用，避免与扩展同时挤压正文。
- 宿主只在 `useModuleHost().renderSidebar` 可用时展示入口。示例在工作台宽度不足 1024px 时使用抽屉，桌面并排时为 Web 顶栏留出空间。关闭要恢复焦点并保留选择。无执行上下文时省略 `contextId`，不能用条目 ID 代替。
- 仅当其他工作台需要摘要时才启用 `provideSidebar`。示例独立登记 `surface: 'inline'`、`match: { slot: 'workspace.sidebar' }` 和 `tools: ['list']`。用 `host.id` 分流，摘要只读，按需加载。替换业务时检查列表结果是否适合共享，必要时改用只返回摘要字段的工具。
- 中英文、深浅主题分别检查 1440×900、1024×768、390×844。验证加载、失败重试、空列表、筛选无结果、未保存编辑、手机返回，以及无扩展、打开、关闭和撤销登记。

`module.config.ts` 的 `dependencies` 和 `permissions.uses` 声明应用和系统工具调用，支持 `<module>.<tool>`、`<module>.*` 和 `*`。已知目标时优先精确声明。模板在 `page.registrations` 声明固定页面，由 Web SDK 自动登记并推导生命周期依赖。只有依赖运行状态的登记才需要 `on('register')`。使用 `chrona.secret()` 或 `chrona.token()` 时，分别声明 `secrets.get` 或 `secrets.token`。调用内核治理工具还需 `permissions.admin: true`，首次启用需要审批。工具可用 `agent: "never"` 禁止 Agent Run 调用与工具委托。OAuth 继续在凭据定义中声明 `scopes`。

固定页面和扩展在 `page.registrations` 分别声明，扩展不作为启动入口。模块级基础设置在 `module.config.ts` 的 `settings` 按键声明，例如 `history: { schema: z.boolean().default(false), title: "History", apply: "next-task" }`。处理器读取 `ctx.params.history`。需要嵌入页面时使用 `<ModuleSettings fields={["history"]} />`，不要嵌套表单。业务表单可用 `SettingsForm` 和 `SettingRow`。

仅在需要自定义凭据交互时，owner `settings` 工具可在同一张表单声明普通字段和 `kind: "secret"` 字段。例如 `{"key":"apiKey","kind":"secret","label":"API key","secretName":"example_api","secretField":"apiKey","configured":false}`。在 `module.config.ts` 的 `secrets` 中声明 `example_api`。Web 先写凭据，再把普通字段提交给 `settings`，`configured` 从模块可读取的非敏感状态生成。

多账号表单使用 `collection.secretBinding`，例如 `{"secretName":"example_imap","fieldFromItemKey":true,"inputLabel":"IMAP password","requiredOnCreate":true,"when":{"field":"auth","equals":"password"}}`。账号行通过 `_secretConfigured` 标记已有的密码。需要独立凭据字段时，`validate` 返回 `credentialField`，账号行通过 `_secretField` 指明清理时所用的同一个字段。OAuth 可声明 `oauthBinding`，例如 `{"secretName":"example_google","provider":"google","scopes":["https://mail.google.com/"],"accountFromItemKey":true,"when":{"field":"auth","equals":"oauth"}}`。Provider 和 scopes 须与批准的模块清单一致。账号行可用 `_oauthReady` 表示是否能发起授权，用 `_oauthAccount` 绑定账号的独立授权标识。

完全接管一组凭据时，把它列入 `managedCredentials`。需要在写凭据前校验业务字段的 Section 或 Collection 可声明 `validate: true`，由模块用同一业务逻辑处理 `{"action":"validate","input":{...}}`，返回 `{ok,message}`。凭据值不进入 `settings` 的参数或结果。

## 服务端存储

在 `module.config.ts` 的 `data.storage` 字段声明资源，通过 `chrona/storage` 的 `storage.resource(name, kind)` 访问。Blob 和 content 树须声明 `content: true`。凭据走专用密钥接口。具名文件、源码树或专用库等例外说明原因和恢复方法。保留旧数据和连接语义，格式升级声明 `data.schema` 和根目录 `data.migrate`，提交转换依赖并测试旧副本升级、失败及重启。前端经模块工具访问，禁止在浏览器包导入宿主存储。

## 构建与测试

- 按 README 构建独立包并运行包内测试。Mind 协调任务按该阶段要求暂存运行包。
- `preview.ts` 和浏览器截图可用于本地布局调试，例如检查手机视口的主操作和横向溢出。
