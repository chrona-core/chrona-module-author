---
name: chrona-testing
description: "构建、隔离预览和逐项验收"
---

# 从工程到运行包

新建、内联落盘或恢复后，在工程根按 `next` 准备 SDK。以下是未引入提供方 SDK 的 `tool` 路径；它不需要 Web。用独立工作目录，确保 `../release` 是新目录。

```sh
chrona package sdk .
chrona package prepare . --cache ../cache
chrona package build . ../release --cache ../cache
```

- **离线页面**：仅在已取得核准 Web 整包及其运行材料摘要时，给 `sdk`、`build` 两条命令都追加 `--sdk-package "web@${SDK_DIGEST_1:?}=${SDK_DIR_1:?}"`。其他提供方按 `next` 逐个绑定。
- **在线取件**：已批准的 SDK 准备只对本次调用有效，独立构建须由宿主对同一目标另行授权。变量、版本 hash、目录和 `web.catalog` 均不能授权，不混用离线参数。`chrona admin` 是本机管理员入口，不是模型工具。缺授权时保留工程，告知用户哪一步需要管理员批准；不得自行审批、自动重试或暗示批准后会自动续跑。
- **类型检查**：`prepare` 准备冻结依赖缓存，不等于工程已有 `node_modules`。有匹配锁文件的开发依赖和 TypeScript 时运行 `tsc -p .chrona/tsconfig.json`。`.chrona/` 只供开发，不覆盖用户配置或把平台 SDK 装成 npm 依赖。
- **核对目标**：逐项对比 `.chrona/sdk.json` 的 `imports` 与 `../release/chrona-material.json` 的 `build.sdk.imports`，检查提供方摘要、入口、构建器、协议和运行时。缺件、混版或目标过期时保留工程，报告阶段、文件、预期与实得值；取得正确核准材料再准备、重建，不换同名包。离线通过不证明在线兼容。

## 运行与定位失败

把测试列入 `build.tests`。在独立运行包目录用匹配的 Chrona SDK 和隔离数据运行声明的测试。原样 `page` 用 `bun --no-install test.ts`；`tool` 使用 `chrona/testing`，有匹配的 Chrona 源码和全新测试目录时，例如：

```sh
(cd ../release && export CHRONA_SDK="${CHRONA_ROOT:?}/packages/app-sdk" &&
  CHRONA_MODULE="$PWD" CHRONA_DATA="${TEST_ROOT:?}/data" CHRONA_CONTENT="${TEST_ROOT:?}/content" \
  bun --no-install --preload "$CHRONA_SDK/chrona-sdk-loader.ts" test.ts)
```

`CHRONA_ROOT`、`TEST_ROOT` 均用绝对路径。若提示缺少进程守护程序，先将 `CHRONA_PROCESS_HELPER` 指向已备好的匹配平台可执行文件（例如 Linux x64 的 `$CHRONA_ROOT/packages/process/bin/linux-x64/chrona-process-guardian`），不关闭监督。

仅需独立检查或详细诊断且工具可用时，调用 `author.validate({name,release})`，`release` 为构建目录绝对路径；手选材料改传 `{name,material}`，已存材料用 `{path}`。交付自带验证，无需预先调用。

核对 `ok`、`tests.ran`、`tests.ok`，跳过不算通过。用 `author.validation-report({id,offset})` 从 0 按 `nextOffset` 读完原报告：`diagnostics.reportId` 按项，`tests.reportId` 按字节。不要为读日志重跑测试。

- 绑定错误：对照 `module.json` 的 `protobuf.methods`、`generated/` 和 `module.config.ts`。按 `chrona-tools` 修源并重新生成，重建后复测原失败用例。
- 页面动作缺失：补齐对应业务工具和处理器，或移除无用引用。按工程 README 预览并结束自己启动的服务；在获准的真实 Web 中另验登记、资源、增删改查、重启读回、旧 revision 和未挂载动作拒绝。

## 从用户入口验收

聊天在新会话用日常措辞，区分能直接回答与必须调工具的请求。只凭实际可见的短描述和参数选工具，记录缺入口、歧义、首次误选、填错及额外查阅。独立核对保存结果、取数次数、同名对象和未指定字段。人工契约检查不等于真实模型实测。

逐分支测最小合法输入、缺项、互斥混填、显式默认值和残缺响应。确认协议拒绝发生在处理器之前；业务拒绝或越权无误写。核对多次累计精度、空白与 Unicode 原文、跨段完整读取。按需求分报实测、失败与未验项。
