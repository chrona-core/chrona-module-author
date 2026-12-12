# author 源码与检查

## 应用展示元数据

模块可在仓库根目录提供 `meta.json`。`schema` 固定为 `1`。`title`、`descriptionEn`、`category` 为英文，`titleZh`、`description`、`categoryZh` 为简体中文。六个文案字段均必填且不能为空，标题最多 80 字符，简介最多 160 字符，分类最多 60 字符。`icon` 可省略，填写时使用匹配 `/^[a-z][a-z0-9-]{1,40}$/` 的 Lucide kebab-case 名称，例如 `folder-open`。官方模块使用 Store 与 Web 均支持的名称。Web 遇到未知名称时显示 `LayoutGrid`。

把 `meta.json` 纳入 `chrona-material.json` 的 `source`。生成发行目录的构建脚本须把它一同打包。应用清单 `module.json` 继续使用内核既有的严格契约。

主页面注册时，从本模块的 `meta.json` 取 `icon`，以 `title` 和 `descriptionEn` 作为默认文案，以 `titleZh` 和 `description` 填写 `localizations["zh-CN"]`。同模块的其他页面可声明各自的页面文案。

修改官方模块的展示信息后，在 Store checkout 运行 `bun scripts/sync-meta.ts --write`，并提交生成的 `catalog.json`。`bun scripts/sync-meta.ts` 检查目录是否同步。脚本读取同级模块 checkout，保留仓库、提交固定值及安装条件。运行中的 Store 使用随版本交付的目录。

本仓库维护应用源码及应用私有测试。Chrona 主仓只提供通用 kernel、宿主、CLI、SDK 与合同；不再保存应用源码、应用共享业务包或固定应用副本。应用间组合测试放在拥有者的 `integration/`，使用同级 `chrona-module-*` checkout；通用 kernel/宿主测试依赖使用同级 `Chrona/` checkout。这些路径用于开发组合，不是自动安装或运行应用的入口。

路由调用辅助 `applicationCall` 与分页遍历 `readItems` 统一由宿主注入的 `chrona` SDK 提供；不再在应用内复制私有 `kernel-client.ts` 或 `pagination.ts`。

`author.template`、`author.export`、`author.checkout` 与 `author.source` 在向本地工作区写出源码时，会自动生成排除在提交材料外的 `.chrona/`、`bunfig.toml` 与 `tsconfig.json`（含当前宿主 `chrona` SDK、`calls.d.ts` 以及通过 `web.catalog({ sdk: true })` 动态拉取的 `@chrona/web-ui` 构建器与声明）。`author.validate` 内置 TypeScript 合同诊断（`typecheck`）、页面制品约束检查（检查 `dist/page.js`、`dist/ui.js`、`dist/workspace.js` 与 `page-bundle.js`。页面 JavaScript 上限为 256 KiB，配套自定义 CSS 上限为 64 KiB），并将依赖安装超时（120s）与测试运行超时（30s）分离。

当前材料接口使用单应用 `target`/`item`/`member`，没有成组提交。应用业务测试与上下游类型检查由当前 Agent/Author 在应用工作区组织，内核负责受控安装。`integration/module-policy-author.bun.test.ts` 只检查 Author 自己的合同，不再枚举其他应用或调用内核业务测试/typecheck。旧 `author-conversation-submission` 与 `author-material-roundtrip` 集成测试依赖已退役的成组发布、内核业务测试调度和 ExecutionAttempt，因此删除；文件/二进制往返、模式与摘要、未知回执、权限和原 key 重放仍在 Author 自有测试源码中覆盖。HTTP/SDK 权限及共享 digest 格式检查仍在 `integration/`。

`author.checkout({moduleId,hash,to:"git"})` 打开内核的持久应用仓库。当前 Agent 可在该仓库用原生 Git 开发，也可在自选目录开发，并通过 `author.submit` 的 `item.dir` 绝对路径导入选定 `item.commit`。Author 只暂时转运提交及其可达对象，内核持久保存并安装指定提交。旧版材料继续通过 import/export 和固定摘要交付。Git 工作流记录实际检查、原请求键、回执、`sourceCommit` 和应用版本 hash。主仓合同、SDK/工具目录及固定发行资源由各自流程管理。
