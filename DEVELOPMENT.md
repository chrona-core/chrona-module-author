# author 源码与检查

## 存储（AUTHOR-023）

在 `module.config.ts` 的 `data.storage` 字段声明资源，用 `chrona/storage` 的 `storage.resource(name, kind)` 取得 KV、SQLite、Blob 或文件树。Blob 与 content 树声明 `content: true`。凭据走专用密钥接口。具名文件、源码树或专用库等例外说明原因和恢复方法。保留旧数据和连接语义，格式升级声明 `data.schema` 和根目录 `data.migrate`，提交转换依赖并测试旧副本升级、失败及重启。

在迁移入口中 `await runMigration(1, 2, convert)`，从 `chrona/storage` 导入。仅操作传入的临时 data 目录，失败抛错并保持非零退出。SQLite 转换后调用 `checkIntegrity(db)`，另核对业务记录。仅切换 SDK 不升版本。

## 紧凑页面与工作台（AUTHOR-001 / WEB-073）

使用 `author.template({ variant: 'page', name, description })` 后，先查活动 Web 的 `web.catalog` 和生成的 `AGENTS.md`。生成材料中的 `src/pages.ts` 同时供激活和本地预览使用。

| 场景 | 入口与布局 | 验收重点 |
| --- | --- | --- |
| 紧凑列表 | 默认 `document`。参考 `src/App.tsx` 的标题、筛选、行操作和编辑弹窗 | 无结果、重试、删除确认、未保存修改 |
| 列表与详情 | 将 `layout` 改为 `'workspace'`。参考 `src/Workspace.tsx` | 保留 Web 导航，应用列表独立滚动，手机能返回列表 |
| 使用扩展 | 工作台按需调用 `renderSidebar` | 无扩展时隐藏入口，宽屏并排，窄屏抽屉，关闭保留选择 |
| 提供摘要 | 独立选择 `provideSidebar = true`，按 `workspace.sidebar` 登记 | 在其他工作台验证只读工具范围，自己的摘要不会重复展示 |

复用共享控件与语义色，保留触控尺寸。中英文、明暗主题各验证 1440×900、1024×768 和 390×844。在 `module.config.ts` 声明 `page: { entry: "src/App.tsx", title: "My app" }`，有自定义 CSS 时增加 `styles` 路径数组。标准构建器用目标 Web SDK 调用 `buildChronaPage`，自动记录构建器摘要。

## 应用展示元数据

在 `module.config.ts` 的 `metadata` 字段中声明展示信息。`schema` 固定为 `1`。`title`、`descriptionEn`、`category` 为英文，`titleZh`、`description`、`categoryZh` 为简体中文。六个文案字段均必填且不能为空，标题最多 80 字符，简介最多 160 字符，分类最多 60 字符。`icon` 可省略，填写时使用匹配 `/^[a-z][a-z0-9-]{1,40}$/` 的 Lucide kebab-case 名称，例如 `folder-open`。官方模块使用 Store 与 Web 均支持的名称。Web 遇到未知名称时显示 `LayoutGrid`。

`chrona package prepare` 准备锁定依赖，`chrona package build` 生成独立运行包。`meta.json`、`module.json` 与 `chrona-material.json` 仅由构建生成。模板使用 `export default defineModule(...)` 和精确 SemVer `version`，构建时自动生成 `manifestVersion: 1`。`provides` 以本地名声明契约版本，稳定工具的 `contract` 引用该名；用 `dependencies` 按 `应用名.契约名` 声明版本、可选性与调用。固定页面由 `page` 自动登记；自定义登记在依赖中声明 `register`。平台推导所需的生命周期版本和调用声明。用 `modules.compatibility({manifest, offline: true})` 校验结构与语义，提交前省略 `offline` 复核当前依赖。

主页面注册时，从本模块的 `meta.json` 取 `icon`，以 `title` 和 `descriptionEn` 作为默认文案，以 `titleZh` 和 `description` 填写 `localizations["zh-CN"]`。同模块的其他页面可声明各自的页面文案。

修改官方模块的展示信息后，在 Store checkout 运行 `bun scripts/sync-meta.ts --write`，并提交生成的 `catalog.json`。`bun scripts/sync-meta.ts` 检查目录是否同步。脚本读取同级模块 checkout，保留仓库、提交固定值及安装条件。运行中的 Store 使用随版本交付的目录。

本仓库维护应用源码及应用私有测试。Chrona 主仓只提供通用 kernel、宿主、CLI、SDK 与合同；不再保存应用源码、应用共享业务包或固定应用副本。应用间组合测试放在拥有者的 `integration/`，使用同级 `chrona-module-*` checkout；通用 kernel/宿主测试依赖使用同级 `Chrona/` checkout。这些路径用于开发组合，不是自动安装或运行应用的入口。

路由调用辅助 `applicationCall` 与分页遍历 `readItems` 统一由宿主注入的 `chrona` SDK 提供；不再在应用内复制私有 `kernel-client.ts` 或 `pagination.ts`。

`author.template`、`author.export`、`author.checkout` 与 `author.source` 在向本地工作区写出源码时，会自动生成排除在提交材料外的 `.chrona/`、`bunfig.toml` 与 `tsconfig.json`（含当前宿主 `chrona` SDK、`calls.d.ts` 以及通过 `web.catalog({ sdk: true })` 动态拉取的 `@chrona/web-ui` 构建器与声明）。`author.validate` 内置 TypeScript 合同诊断（`typecheck`）、页面制品约束检查（检查 `dist/page.js`、`dist/ui.js`、`dist/workspace.js` 与 `page-bundle.js`。页面 JavaScript 上限为 256 KiB，配套自定义 CSS 上限为 64 KiB），并将依赖安装超时（120s）与测试运行超时（30s）分离。

当前材料接口使用单应用 `target`/`item`/`member`，没有成组提交。应用业务测试与上下游类型检查由当前 Agent/Author 在应用工作区组织，内核负责受控安装。`integration/module-policy-author.bun.test.ts` 只检查 Author 自己的合同，不再枚举其他应用或调用内核业务测试/typecheck。旧 `author-conversation-submission` 与 `author-material-roundtrip` 集成测试依赖已退役的成组发布、内核业务测试调度和 ExecutionAttempt，因此删除；文件/二进制往返、模式与摘要、未知回执、权限和原 key 重放仍在 Author 自有测试源码中覆盖。HTTP/SDK 权限及共享 digest 格式检查仍在 `integration/`。

`author.checkout({moduleId,hash,to:"git"})` 打开内核的持久应用仓库。当前 Agent 可在该仓库用原生 Git 开发，也可在自选目录开发，并通过 `author.submit` 的 `item.dir` 绝对路径导入选定 `item.commit`。Author 只暂时转运提交及其可达对象，内核持久保存并安装指定提交。旧版材料继续通过 import/export 和固定摘要交付。Git 工作流记录实际检查、原请求键、回执、`sourceCommit` 和应用版本 hash。主仓合同、SDK/工具目录及固定发行资源由各自流程管理。
