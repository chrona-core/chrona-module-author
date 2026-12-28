# Author 预期表现表

> **规范依据**：本文件遵循 `Chrona/docs/specs/README.md` 中的预期表现表规范。只描述外部可观测行为，后续测试请在标题中引用 `[AUTHOR-NNN]`。

- **模块 / 子系统**：`author`
- **仓库位置**：`chrona-module-author`
- **ID 前缀**：`AUTHOR`
- **最近核对**：2026-12-09

`tested` 表示已有对应自动化断言。`verified` 表示已按要求完成真实环境验证。本表为静态映射。测试路径相对本仓，跨仓路径从工作区根目录起算。

## 1. 职责范围与非目标

- **职责范围**：提供应用创作指导、工具/页面模板、源码读写与材料导入导出、本地检查、固定版本材料暂存、历史回执与试点观察清单查询。
- **明确非目标（Out of Scope）**：由当前 Agent 负责开发构建，内核负责准入、审批、激活和候选版本状态；Author 不创建新的 Run、不授予执行权限，也没有自己的注册页面。页面模板属于生成的应用材料。

## 2. 核心功能预期表现表

| ID | 场景 / 前置条件 (Given) | 触发动作 (When) | 预期表现 (Then) | 异常 / 边界表现 | 验证层级与用例 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| AUTHOR-024 | 验证含 dist/page.js 的应用 | 联机工作区验证 | 用真实页面向内核复核当前 Web 导出，不执行页面脚本 | 缺少导出时阻止验证，纯离线校验仍只检查材料 | material.bun.test.ts | implemented |
| AUTHOR-023 | 创建或验证持久化应用 | 两种模板及工作区 | 通过 chrona/storage 使用具名资源，Author 工作区归 content 树，页面示例通过具名 KV 持久化，预加载与类型检查一致 | 迁移材料缺失时报错 | Unit `author.bun.test.ts`、`material.bun.test.ts` | `tested` |
| AUTHOR-001 | owner 请求新应用模板 | `author.template`（默认 `tool` 或 `page`） | 生成单一声明 `module.config.ts` 和锁定输入；用 `defineModule` 与 `zod` 声明工具，用 `defineHandlers<typeof config>` 实现。标准构建自动处理默认入口 `index.ts` 和声明的测试。页面模板在同一声明中配置清单 KV 资源和 `src/App.tsx`，由目标 Web SDK 构建 `dist/page.js`。返回 `kind: module-template`、名称、文件路径与内容；`next` 只列落盘、模板入口、构建和测试，开发规范见 Author Skills。页面模板含 Web 注册、锁文件和清单示例，默认紧凑列表，可选双层导航工作台及独立只读摘要（WEB-073），先从用户原话提取可验证结果和排除项，仅澄清影响结果的歧义；替换示例业务后通过 `chrona package prepare` 和 `chrona package build` 生成独立包并运行包内测试，核对实际结果，本地预览与截图用于可选调试 | 名称用 2–41 个小写字母、数字或连字符，以字母开头。无效名称或变体返回 `invalid`。内联读取不写工作区或跨应用调用 | `Unit` `author.bun.test.ts` — `template returns a deterministic valid starter without touching files`、`page template ships the actual locked source and an activatable Web manifest` | `tested` |
| AUTHOR-002 | owner 指定新绝对工作目录 | `author.template` 提供 `to` | 落盘与内联模板相同的文件，返回目录、文件路径及指引，生成本地 SDK 开发配置 | 已占用目录拒绝；不允许目标与应用私有存储重叠 | `Unit` `author.bun.test.ts` — `page template writes the same bytes to a new workspace and returns paths only` | `tested` |
| AUTHOR-004 | 有安全的 `sources/<workspace>` 文件路径 | `author.write` | 写入 UTF-8 文本，返回 `path`、字节 `size`，保留既有可执行属性 | 拒绝非文本/不安全路径、非普通文件、超限输入；分发包只读；当前源码上限 2 MiB | `Unit` `files.bun.test.ts` — `source writes preserve exact UTF-8 bytes, executable bits and UTF-16 read offsets`；`Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`（错误断言）；`test.ts`（离线 SDK harness 覆盖实际读写上限） | `tested` |
| AUTHOR-005 | 源码或已暂存 UTF-8 文件存在 | `author.read` | 返回 `path,size,offset,nextOffset,eof,content`，`size` 为字节，偏移和 `limit` 为 UTF-16 单元，默认 2000 单元，不拆代理对（`limit:1` 可返回整对） | `limit` 1–2000、偏移落在代理对中间或超出长度、非 UTF-8 均拒绝；文件当前上限 2 MiB，缺失返回 `not_found` | `Unit` `files.bun.test.ts` — `source writes preserve exact UTF-8 bytes, executable bits and UTF-16 read offsets`；`Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`；`test.ts`（离线 SDK harness 覆盖超过 64 KiB 的读取） | `tested` |
| AUTHOR-006 | 公共根目录或安全材料目录 | `author.list` | 按名称排序，返回 `path,entries,offset,total,nextOffset`，按条目偏移翻页至 `null`；公共根仅展示存在的 `packages`、`sources`，子目录返回名称和文件/目录类型 | 空根返回空数组；缺失返回 `not_found`，不安全条目拒绝；正整数 `limit` 可选，每页按 16 KiB JSON 预算缩短 | `Unit` `files.bun.test.ts` — `directory pages fit serialized bytes, including long escaped names, and cover every entry`；`Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`；`test.ts`（由 `author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` 调用） | `tested` |
| AUTHOR-007 | 本地可信目录有明确选择的源码、制品和构建说明 | `author.import` | 完整导入 `sources/<workspace>`，记录 `chrona-material.json`、制品摘要与执行属性，返回路径、记录、文件数、字节数、材料摘要 | 不合法选择、摘要或模式不符、文件变化及不安全路径拒绝；已占用目录默认冲突，显式 `overwrite: true` 替换整个目录，非法替换保留原树 | `Unit` `material.bun.test.ts` — `source and binary record round-trips through import, atomic stage and complete export`、`overwrite imports stage a clean replacement and preserve the old tree on invalid input`、`explicit selection rejects identity claims, digests, overlap, hidden storage and excessive counts` | `tested` |
| AUTHOR-008 | 自有完整版本材料可读 | `author.export` | 导出完整文件字节和可执行属性到明确绝对目录，返回路径、目标及摘要等计数；附本地开发配置 | 默认拒绝占用目标；显式覆盖整体替换目录；私有存储、非法路径、材料摘要/模式/成员漂移拒绝 | `Unit` `material.bun.test.ts` — `source and binary record round-trips through import, atomic stage and complete export`、`overwrite exports replace an existing directory completely and reject aliases or private storage`、`artifact digest, mode, membership and source limits are revalidated before export or staging` | `tested` |
| AUTHOR-009 / CONFIG-003 | 协调器暂存选定材料 | `author.stage` | 固定 `packages/<stage>/source` 和 `provenance.json`，返回目录、检查、文件字节计数、材料身份 `receipt`、指向暂存运行包的 `moduleConfig` 和用户审核后执行 `chrona apply` 的 `next` 指引，不修改配置、不代表批准或激活 | 在发布选定文件前检查材料。目标已存在、检查失败或导入后摘要变更时拒绝暂存。来源声明由调用方提供。暂存仅做结构检查，返回 `tested:false,activated:false`，不申请准入 | `Unit` `material.bun.test.ts` — `source and binary record round-trips through import, atomic stage and complete export`、`stage reuses exact-snapshot checks, leaves invalid material unstaged and never runs tests`；`Integration` `integration/author-material-digest.bun.test.ts` — `Author stage digest above 1 MiB matches kernel receipt`（artifacts/interpreted） | `tested` |
| AUTHOR-010 | 从工作区选择材料进行暂存 | `author.stage` 带 `material` | `PLAN.md` 可选，选为源码时只需非空 UTF-8 文本。观察声明可选，省略时为零点。若有声明，从 schema 1 声明生成或核对 `observation-points.json`、制品摘要和记录 | 无效材料、无声明的独立清单或清单漂移拒绝发布。修正本地检查错误后可重试同一目录。完全相同的源码快照可重用，已有不同快照冲突 | `Unit` `plan.bun.test.ts` — `delivery plans accept short notes and unfinished lifecycle checks`；`material.bun.test.ts` — `stage accepts optional review files and preserves a declared observation inventory`、`material validation rebuilds the observation inventory and rejects duplicates or drift` | `tested` |
| AUTHOR-011 | owner 指定准确应用 ID、版本 hash 与准入 | `author.source` | 通过内核导出精确基线至新 `sources/<workspace>`，可按名称和请求键创建准入，并可复制同一摘要到绝对开发目录 | 缺少所需准入参数、内核失败、摘要缺失或变化、目标已占用均失败；不自行推断最新版本 | Integration `author.bun.test.ts`（离线 SDK 执行 `test.ts`）、`chrona-module-web/integration/desktop-lifecycle.bun.test.ts`（按已激活版本取回源码） | `tested` |
| AUTHOR-012 | owner 已解析当前活动版本 | `author.checkout` | 检查当前活动 hash，取得准入并导出准确基线至必填的 Chrona 相对路径 `to`，例如 `sources/mail-review`。提供 `workspace` 时额外复制至新的宿主绝对目录，省略时只导出到 `to` | 版本不再活动返回 `conflict`。目标占用或额外复制缺摘要时失败 | `Integration` `test.ts` 离线 SDK 调用、`author.bun.test.ts` 工具 schema | `tested` |
| AUTHOR-015 | 已知回执 ID 或原请求键（可含准入 ID） | `author.receipt` | 返回内核精确候选回执，保留状态和未知/错误结果，不自动重试提交或选最新回执 | 拒绝混用选择器；内核查询失败按原错误传播 | `Unit` `contracts.bun.test.ts` — `receipt and provenance selectors survive JSON and reject mixed forms`；`Integration` `integration/module-policy-author.bun.test.ts` — `Author receipt forwarding preserves generated candidate states through the declared JSON output` | `tested` |
| AUTHOR-026 | Chat 新建与修改 | plan / proposals / proposal / revise / template / deliver / restore | [应用方案](../../chrona-design/plans/app-intent-review.md)按对话保存版本，工程与交付事实可查，AI 根据自然对话推进 | 会话隔离；保留历史；无确认门槛；不激活 | proposals.bun.test.ts、author.bun.test.ts、test.ts | 隔离验证 |
| AUTHOR-025 | 当前 Run 已构建本地包并获得材料摘要 | `author.deliver` | 校验同一快照的摘要、兼容性和实际测试结果；原子冻结待审包及显式选择的工程，返回路径、双方摘要和配置意图，引导 Chat Agent 通过 config.stage 暂存给用户审核。stage 也支持附带工程；checkout 可按活动材料摘要及指定交付目录恢复匹配的工程 | 摘要不符、未测或失败不得交付，不调用激活 | Integration `author.bun.test.ts`（真实构建与离线 SDK `test.ts`，含失败和摘要冲突） | `tested` |
| AUTHOR-016 | 已有源码、暂存包或选定的本地文件可供检查 | `author.validate` | 返回 `ok,path,checks,tests,materialDigest,diagnostics`。检查 manifest、入口、工具、锁文件、类型合同和页面制品。每次锁定依赖安装 120 秒，每条测试命令 30 秒。两种模式默认执行测试，只有检查与实测均通过才返回 `ok:true` | 无测试或显式跳过时返回 `ran:false,ok:null`；类型检查不完整不算通过。`tests.output` 预览末尾 8 KiB，失败标示步骤；区分安装超时、安装失败和测试超时。摘要不符返回 `conflict` | `Unit` `material.bun.test.ts` — `validateWorkspace passes a valid module and discovers a passing local test`、`validateWorkspace reports failing test output and supports explicitly skipping tests`、`no-test materials stay locally usable with truthful skipped test results`、`validateWorkspace catches TypeScript contract errors and enforces zero-CSS page artifact rules`、`local timeout bounds shell descendants holding output pipes`。`Integration` `test.ts` 离线 SDK harness 验证拒绝结果、剩余诊断及摘要变化 | `tested` |
| AUTHOR-017 | Mind 请求当前绑定的 QQ 试点精确版本库存 | `author.observation-points` | 以指定 `moduleId,hash` 绑定 QQ 版本，转发 `observation-points` 返回值，调用超时 3000 ms | 非 Mind 调用方 `forbidden`，非绑定 QQ `invalid`，下游错误传播 | `Integration` `test.ts`（`author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` 中执行身份、绑定目标和返回值断言）；超时缺专项用例 | `tested` |
| AUTHOR-018 | 已导入版本材料需要保存或传输 | 导入、暂存、导出并核对摘要 | 文件清单精确绑定内容、字节长度和可执行属性；同目标并发发布只有一个完整成功者；新材料记录包含构建输入 | 源码总预算含记录为 2 MiB，单制品 64 MiB、制品总 256 MiB；超限或名单/版本漂移不发布新快照 | `Unit` `material-summary.bun.test.ts` — `material hash uses the exact path, size, bytes and executable mode`；`material.bun.test.ts` — `concurrent publication has exactly one complete winner and cleans only its own temps`、`64 MiB binary limit is supported, larger sparse files fail without publication`、`source budget reserves the material record before any import is published` | `tested` |
| AUTHOR-019 | 经宿主路由的调用方请求 Author 能力 | 调用公开工具 | manifest 中 `write/read/list` 对 owner、modules 可见，`observation-points` 对 modules 可见（限 Mind），其他工具对 owner 可见；普通应用错误映射为 SDK 支持的错误码 | 未授权调用拒绝；文件缺失 `not_found`、不安全材料 `invalid`、I/O 失败 `failed`、冲突 `conflict`、超限 `too_large`；通用 I/O 失败原因目前可能归并，详细结构化日志存在缺口 | `Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`；`author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` | `tested` |
| AUTHOR-020 | 旧版要求交付计划包含架构章节及 Mermaid 图 | 核对计划 | 该格式门槛已废弃。可选计划的现行行为见 `AUTHOR-010` | 无 | 历史条目 | `deprecated` |
| AUTHOR-021 | owner 持有应用 ID 和活动版本 hash，或协调器持有精确源码准入 | `author.checkout` 传入 `to: "git"`，或 `author.source` 传入 `input.format: "git"` | 返回内核持久工作区 `repository`、`sourceCommit`、`materialDigest` 和已核实的 `upstream`（如有）。Agent 可在仓库中使用普通 Git 命令。独立运行包可导出，无法打开无来源的 Git 仓库 | 内核核对精确版本和准入，保留分支及未提交修改 | `workflow.ts` | `implemented` |

`diagnostics.items` 包含 `file,line,column,code,message`。文件路径相对于材料根，行列从 1 开始，缺失位置用 `null`。每页最多 8 项，序列化条目预算为 12 KiB。消息超过 1024 个 UTF-16 单元时返回截取的文本和 `messageTruncated: true`。`total` 是总项数，`shown` 是本页项数，`omitted` 是本页未展示的项数（含先前页）。`nextOffset` 为 `null` 时已无后续页。

`tests.outputTruncated` 标示输出预览不完整，`outputBytes` 为 UTF-8 输出字节数。日志超出预览、诊断未全展示或消息被缩短时，原调用方可用 `tests.reportId` 或 `diagnostics.reportId` 调用 `author.validation-report({id,offset})`，从 0 按字节跟随 `nextOffset` 到 `null`，拼接 `content` 还原输出或完整诊断 JSON 数组；读取不重新检查或执行。保存失败有 `reportError`。兼容旧 `diagnosticOffset` 参数的 `author.validate` 是重新检查，正偏移不重跑应用测试，传入 `materialDigest` 可拒绝已变更材料。

## 3. 模块级不变量与状态转换

- `AUTHOR-009`、`AUTHOR-018`：暂存和导出材料与精确摘要一致，已占用的包目标不会被替换。原目录的显式覆盖由独立导入或导出工具处理。
- `AUTHOR-015`：按原回执 ID 或请求键查询内核历史回执，不推断未知结果。
- 阶段 5 的 Author 用例验证 page 模板附带锁定源码、`buildChronaPage` 构建入口及可激活的 Web 清单。E03 在 1440×900、1024×768、390×844 经实际 Web/Author 入口检查材料、迁移失败、升级、回滚及活动页面版本。[模板用例](../author.bun.test.ts) · [E03](../../chrona-module-web/integration/author-upgrade.browser-test.ts)
- `AUTHOR-003`、`AUTHOR-019`：创作指导和本地材料不授予新调用身份或执行权限。
- **关联全局不变量**：[系统不变量](../../Chrona/docs/specs/invariants.md)中的 `INV-002`、`INV-003`、`INV-010`、`INV-022`。Git 工作流关联 `KERNEL-194`–`KERNEL-198` 和 `JOURNEY-018`。
- **验证缺口**。尚未重新运行 real-Pi 对话审计。`checkout` 版本变动和额外工作目录、`observation-points` 下游超时、回执未知或错误路径与隐藏 I/O 原因的结构化日志缺专项验证。

## 5. 变更记录（仅记录行为级变更）

| 日期 | 涉及 ID | 变更说明 |
| :--- | :--- | :--- |
| 2026-12-05 | AUTHOR-001 至 AUTHOR-020 | 初版建立，静态核对源码及现有测试 |
| 2026-12-06 | AUTHOR-001、AUTHOR-003、AUTHOR-009、AUTHOR-010、AUTHOR-013、AUTHOR-014、AUTHOR-020 | 支持工作区一步提交与同目录修正重试，简化计划与观察声明，页面预览改为可选调试 |
| 2026-12-09 | AUTHOR-021、AUTHOR-022 | 打开持久 Git 工作区，导入旧 Git 历史和提交选定的 Git commit，沿用精确回执 |
