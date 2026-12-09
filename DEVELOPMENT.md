# author 源码与检查

本仓库维护应用源码及应用私有测试。Chrona 主仓只提供通用 kernel、宿主、CLI、SDK 与合同；不再保存应用源码、应用共享业务包或固定应用副本。应用间组合测试放在拥有者的 `integration/`，使用同级 `chrona-module-*` checkout；通用 kernel/宿主测试依赖使用同级 `Chrona/` checkout。这些路径用于开发组合，不是自动安装或运行应用的入口。

路由调用辅助 `applicationCall` 与分页遍历 `readItems` 统一由宿主注入的 `chrona` SDK 提供；不再在应用内复制私有 `kernel-client.ts` 或 `pagination.ts`。

`author.template`、`author.export`、`author.checkout` 与 `author.source` 在向本地工作区写出源码时，会自动生成排除在提交材料外的 `.chrona/`、`bunfig.toml` 与 `tsconfig.json`（含当前宿主 `chrona` SDK、`calls.d.ts` 以及通过 `web.catalog({ sdk: true })` 动态拉取的 `@chrona/web-ui` 构建器与声明）。`author.validate` 内置 TypeScript 合同诊断（`typecheck`）、页面制品约束检查（`dist/page.js` 必需、`dist/page.css` 可选且 `<= 64 KiB`），并将依赖安装超时（120s）与测试运行超时（30s）分离。

当前材料接口使用单应用 `target`/`item`/`member`，没有成组提交。应用业务测试与上下游类型检查由当前 Agent/Author 在应用工作区组织，内核负责受控安装。`integration/module-policy-author.bun.test.ts` 只检查 Author 自己的合同，不再枚举其他应用或调用内核业务测试/typecheck。旧 `author-conversation-submission` 与 `author-material-roundtrip` 集成测试依赖已退役的成组发布、内核业务测试调度和 ExecutionAttempt，因此删除；文件/二进制往返、模式与摘要、未知回执、权限和原 key 重放仍在 Author 自有测试源码中覆盖。HTTP/SDK 权限及共享 digest 格式检查仍在 `integration/`。

`author.checkout({moduleId,hash,to:"git"})` 打开内核的持久应用仓库。当前 Agent 可在该仓库用原生 Git 开发，也可在自选目录开发，并通过 `author.submit` 的 `item.dir` 绝对路径导入选定 `item.commit`。Author 只暂时转运提交及其可达对象，内核持久保存并安装指定提交。旧版材料继续通过 import/export 和固定摘要交付。Git 工作流记录实际检查、原请求键、回执、`sourceCommit` 和应用版本 hash。主仓合同、SDK/工具目录及固定发行资源由各自流程管理。
