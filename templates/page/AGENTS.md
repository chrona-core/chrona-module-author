# 修改这个页面工程

先读 [README](README.md) 的构建与预览步骤。替换清单业务时沿以下路径改，保留用户工程、设置和数据。

## 从业务动作到页面

1. 在 `proto/chrona/checklist/v1/checklist.proto` 定义请求、响应与 RPC 注释，按 README 重新生成。`module.config.ts` 的 `base.tools` 绑定生成的 `method`，`index.ts` 用 `defineHandlers<typeof config>` 实现。同步改 `src/checklist.ts` 的业务逻辑、动作名、页面调用、预览夹具和 `test.ts`。
2. 服务端在 `data.storage` 声明具名资源，按 `index.ts` 通过 `chrona/storage` 访问 KV。浏览器只调业务工具。格式变更核对 `data.schema`、`data.migrate`，用旧数据副本验迁移、失败恢复和重启。
3. 沿用 `defineModule(base, page({ entry, styles, title, ...presentation }))` 的组合方式。`@chrona/web-sdk` 负责依赖、`buildChronaPage`、协议合并、资源和固定登记。`src/pages.ts` 控制各入口的 `tools`；动作缺失时补业务声明和处理器或移除引用。聊天可见性、跨应用调用和页面动作分别授权，按实际依赖精确声明。

## 布局与交互

- `src/App.tsx` 默认 `document`，组合 `@chrona/web-ui` 的 `PageShell`、`PageHeader`、`FilterBar`、`SectionPanel`、`ItemRow` 和 `Dialog`。沿用共享控件、浮层和触控尺寸；`src/page.css` 已列入 `styles`，用语义主题变量。
- 在 `src/pages.ts` 改为 `layout = 'workspace'` 时，参考 `src/Workspace.tsx` 的 `SplitWorkspace`。Web 保留全局导航。列表与详情独立滚动，手机可返回。仅当 `renderSidebar` 可用时显示扩展入口，按容器宽度并排或使用抽屉，关闭保留选择。
- 向其他工作台提供摘要才启用 `provideSidebar`。`registrations.sidebar` 独立声明 `surface: 'inline'`、`workspace.sidebar` 和只读 `list`，在另一工作台检查不能写入。
- 基础配置优先使用 `settings`，处理器读取 `ctx.params`。按需嵌入 `ModuleSettings`，不嵌套表单；复杂业务用 `SettingsForm`、`SettingRow`。凭据走专用接口，不进入普通参数或结果。

## 验收

`preview.ts` 和浏览器截图可用于本地布局调试。中英文、深浅主题分别检查 1440×900、1024×768、390×844：加载、空态、筛选无结果、失败恢复、未保存编辑、焦点、滚动和溢出。另验授权入口的实际读写、同名消歧和重启读回；结果未知只核对原操作，不重发。
