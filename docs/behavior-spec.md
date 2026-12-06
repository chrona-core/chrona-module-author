# Author 预期表现表

> **规范依据**：本文件遵循 `Chrona/docs/specs/README.md` 中的预期表现表规范。只描述外部可观测行为，后续测试请在标题中引用 `[AUTHOR-NNN]`。

- **模块 / 子系统**：`author`
- **仓库位置**：`chrona-module-author`
- **ID 前缀**：`AUTHOR`
- **最近核对**：2026-12-06

`tested` 表示已有对应自动化断言。`verified` 表示已按要求完成真实环境验证。测试路径相对本仓。

## 1. 职责范围与非目标

- **职责范围**：提供应用创作指导、工具/页面模板、源码读写与材料导入导出、本地检查、固定版本材料暂存和提交、精确回执与试点观察清单查询。
- **明确非目标（Out of Scope）**：由当前 Agent 负责开发构建，内核负责准入、审批、激活和候选版本状态；Author 不创建新的 Run、不授予执行权限，也没有自己的注册页面。页面模板属于生成的应用材料。

## 2. 核心功能预期表现表

| ID | 场景 / 前置条件 (Given) | 触发动作 (When) | 预期表现 (Then) | 异常 / 边界表现 | 验证层级与用例 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| AUTHOR-001 | owner 请求新应用模板 | `author.template`（默认 `tool` 或 `page`） | 返回 `kind: module-template`、名称、文件路径与内容、后续指引。页面模板含 Web 注册、锁文件和清单示例，指引运行 `bun run build`、`bun test.ts` 后直接提交，本地预览与截图用于可选调试 | 名称用 2–41 个小写字母、数字或连字符，以字母开头。无效名称或变体返回 `invalid`。内联读取不写工作区或跨应用调用 | `Unit` `author.bun.test.ts` — `template returns a deterministic valid starter without touching files`、`page template ships the actual locked source and an activatable Web manifest` | `tested` |
| AUTHOR-002 | owner 指定新绝对工作目录 | `author.template` 提供 `to` | 落盘与内联模板相同的文件，返回目录、文件路径及指引，生成本地 SDK 开发配置 | 已占用目录拒绝；不允许目标与应用私有存储重叠 | `Unit` `author.bun.test.ts` — `page template writes the same bytes to a new workspace and returns paths only` | `tested` |
| AUTHOR-004 | 有安全的 `sources/<workspace>` 文件路径 | `author.write` | 写入 UTF-8 文本，返回 `path`、字节 `size`，保留既有可执行属性 | 拒绝非文本/不安全路径、非普通文件、超限输入；分发包只读；当前源码上限 2 MiB，manifest 描述仍为 64 KiB | `Unit` `files.bun.test.ts` — `source writes preserve exact UTF-8 bytes, executable bits and UTF-16 read offsets`；`Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`（错误断言）；`test.ts`（离线 SDK harness 覆盖实际读写上限） | `tested` |
| AUTHOR-005 | 源码或已暂存 UTF-8 文件存在 | `author.read` | 返回 `path,size,offset,nextOffset,eof,content`，按 UTF-16 单元分页，默认 2000 单元 | `limit` 1–2000、偏移超出长度或非 UTF-8 拒绝；文件当前上限 2 MiB（manifest 描述 64 KiB），缺失返回 `not_found` | `Unit` `files.bun.test.ts` — `source writes preserve exact UTF-8 bytes, executable bits and UTF-16 read offsets`；`Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`；`test.ts`（离线 SDK harness 覆盖超过 64 KiB 的读取） | `tested` |
| AUTHOR-006 | 公共根目录或安全材料目录 | `author.list` | 返回 `path,entries`；公共根仅展示存在的 `packages`、`sources`，子目录返回名称和文件/目录类型 | 空根返回空数组；缺失返回 `not_found`，不安全条目或超过 200 项/16 KiB 输出时整体失败 | `Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`；`test.ts`（由 `author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` 调用） | `tested` |
| AUTHOR-007 | 本地可信目录有明确选择的源码、制品和构建说明 | `author.import` | 完整导入 `sources/<workspace>`，记录 `chrona-material.json`、制品摘要与执行属性，返回路径、记录、文件数、字节数、材料摘要 | 不合法选择、摘要或模式不符、文件变化及不安全路径拒绝；已占用目录默认冲突，显式 `overwrite: true` 替换整个目录，非法替换保留原树 | `Unit` `material.bun.test.ts` — `source and binary record round-trips through import, atomic stage and complete export`、`overwrite imports stage a clean replacement and preserve the old tree on invalid input`、`explicit selection rejects identity claims, digests, overlap, hidden storage and excessive counts` | `tested` |
| AUTHOR-008 | 自有完整版本材料可读 | `author.export` | 导出完整文件字节和可执行属性到明确绝对目录，返回路径、目标及摘要等计数；附本地开发配置 | 默认拒绝占用目标；显式覆盖整体替换目录；私有存储、非法路径、材料摘要/模式/成员漂移拒绝 | `Unit` `material.bun.test.ts` — `source and binary record round-trips through import, atomic stage and complete export`、`overwrite exports replace an existing directory completely and reject aliases or private storage`、`artifact digest, mode, membership and source limits are revalidated before export or staging` | `tested` |
| AUTHOR-009 | 协调器提交记录明确的选定材料 | `author.stage` | 固定 `packages/<stage>/source` 和 `provenance.json`，返回目录、检查、文件字节计数和摘要及 `receipt`。新应用提供请求键时返回准入信息 | 在发布选定文件前检查材料。目标已存在、检查失败或导入后摘要变更时拒绝暂存。来源声明由调用方提供。暂存不执行测试、不等审批 | `Unit` `material.bun.test.ts` — `source and binary record round-trips through import, atomic stage and complete export`、`stage reuses exact-snapshot checks, leaves invalid material unstaged and never runs tests`；`Integration` `integration/author-material-digest.bun.test.ts` — `Author stage digest above 1 MiB matches kernel receipt`（artifacts/interpreted） | `tested` |
| AUTHOR-010 | 从工作区选择材料进行暂存或提交 | `author.stage`、`author.submit` 或 `author.submit-admitted` 带 `material` | `PLAN.md` 可选，选为源码时只需非空 UTF-8 文本。观察声明可选，省略时为零点。若有声明，从 schema 1 声明生成或核对 `observation-points.json`、制品摘要和记录 | 无效材料、无声明的独立清单或清单漂移拒绝发布。修正本地检查错误后可重试同一目录。完全相同的源码快照可重用，已有不同快照冲突 | `Unit` `plan.bun.test.ts` — `delivery plans accept short notes and unfinished lifecycle checks`；`material.bun.test.ts` — `stage accepts optional review files and preserves a declared observation inventory`、`material validation rebuilds the observation inventory and rejects duplicates or drift`；`author.bun.test.ts` — `direct submit validates before publication and retries with the same directory and key` | `tested` |
| AUTHOR-011 | owner 指定准确应用 ID、版本 hash 与准入 | `author.source` | 通过内核导出精确基线至新 `sources/<workspace>`，可按名称和请求键创建准入，并可复制同一摘要到绝对开发目录 | 缺少所需准入参数、内核失败、摘要缺失或变化、目标已占用均失败；不自行推断最新版本 | `Integration` `integration/author-runtime.bun.test.ts` — `Author stages exact Git workspace bytes, replays fixed receipts, and preserves app data across native lifecycle`；`test.ts`（离线 SDK harness） | `tested` |
| AUTHOR-012 | owner 已解析当前活动版本 | `author.checkout` | 检查当前活动 hash，取得准入并导出准确基线至新源码目录；可额外导出至绝对工作目录 | 版本不再活动返回 `conflict`；缺摘要/目标占用失败 | `Integration` `test.ts`（`author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` 断言 checkout）；版本变化及可选目录检查缺专项断言 | `tested` |
| AUTHOR-014 | 当前对话已选定工作区材料，或协调器持有有效准入 | `author.submit`、`author.submit-admitted` | `author.submit({item,material,requestKey?})` 解析当前目标、固定材料并提交，缺省键从目标和摘要生成。`author.submit-admitted({admissionId,requestKey,item,material?})` 按指定准入提交选定材料或暂存材料。两者原样返回内核回执 | 不合格材料在发布前拒绝。修正后可复用同目录和请求键。摘要变化拒绝提交。未知结果查原请求。内核处理审批与激活 | `Unit` `author.bun.test.ts` — `direct submit validates before publication and retries with the same directory and key`、`submit-admitted rejects unsupported nested parameter keywords before staging`、`submit-admitted rejects invalid output schemas before publication and accepts corrections at the same directory and key`、`direct submit pins new, active and registered targets`；`Integration` `test.ts` 离线 SDK harness、`integration/author-runtime.bun.test.ts` — `Author stages exact Git workspace bytes, replays fixed receipts, and preserves app data across native lifecycle` | `tested` |
| AUTHOR-015 | 已知回执 ID 或原请求键（可含准入 ID） | `author.receipt` | 返回内核精确候选回执，保留状态和未知/错误结果，不自动重试提交或选最新回执 | 拒绝混用选择器；内核查询失败按原错误传播 | `Unit` `contracts.bun.test.ts` — `receipt and provenance selectors survive JSON and reject mixed forms`；`Integration` `integration/module-policy-author.bun.test.ts` — `Author receipt forwarding preserves generated candidate states through the declared JSON output` | `tested` |
| AUTHOR-016 | 源码/已暂存材料可供检查 | `author.validate` | 返回 `ok,path,checks,tests,materialDigest`；检查 manifest/入口/工具、锁文件、类型合同和页面制品；可在临时快照安装锁定依赖（120 秒）并运行声明脚本/Bun 测试（30 秒），执行输出上限 8 KiB | 缺失、非法材料等返回失败检查和指引；支持显式跳过测试、无测试时如实返回 `ran:false,ok:null`；测试失败、超时、环境失败均有原因及输出 | `Unit` `material.bun.test.ts` — `validateWorkspace passes a valid module and discovers a passing local test`、`validateWorkspace reports failing test output and supports explicitly skipping tests`、`no-test materials stay locally usable with truthful skipped test results`、`validateWorkspace catches TypeScript contract errors and enforces zero-CSS page artifact rules`、`local timeout bounds shell descendants holding output pipes` | `tested` |
| AUTHOR-017 | Mind 请求当前绑定的 QQ 试点精确版本库存 | `author.observation-points` | 以指定 `moduleId,hash` 绑定 QQ 版本，转发 `observation-points` 返回值，调用超时 3000 ms | 非 Mind 调用方 `forbidden`，非绑定 QQ `invalid`，下游错误传播 | `Integration` `test.ts`（`author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` 中执行身份、绑定目标和返回值断言）；超时缺专项用例 | `tested` |
| AUTHOR-018 | 已导入版本材料需要保存或传输 | 导入、暂存、导出并核对摘要 | 文件清单精确绑定内容、字节长度和可执行属性；同目标并发发布只有一个完整成功者；新材料记录包含构建输入 | 源码总预算含记录为 2 MiB，单制品 64 MiB、制品总 256 MiB；超限或名单/版本漂移不发布新快照 | `Unit` `material-summary.bun.test.ts` — `material hash uses the exact path, size, bytes and executable mode`；`material.bun.test.ts` — `concurrent publication has exactly one complete winner and cleans only its own temps`、`64 MiB binary limit is supported, larger sparse files fail without publication`、`source budget reserves the material record before any import is published` | `tested` |
| AUTHOR-019 | 经宿主路由的调用方请求 Author 能力 | 调用公开工具 | manifest 中 `write/read/list` 对 owner、modules 可见，`observation-points` 对 modules 可见（限 Mind），其他工具对 owner 可见；普通应用错误映射为 SDK 支持的错误码 | 未授权调用拒绝；文件缺失 `not_found`、不安全材料 `invalid`、I/O 失败 `failed`、冲突 `conflict`、超限 `too_large`；通用 I/O 失败原因目前可能归并，详细结构化日志存在缺口 | `Integration` `integration/author-runtime.bun.test.ts` — `fresh Author returns bounded missing-source errors through the production native SDK route`；`author.bun.test.ts` — `ordinary author material workflow passes the offline SDK author harness` | `tested` |
| AUTHOR-020 | 旧版要求交付计划包含架构章节及 Mermaid 图 | 核对计划 | 该格式门槛已废弃。可选计划的现行行为见 `AUTHOR-010` | 无 | 历史条目 | `deprecated` |

## 3. 模块级不变量与状态转换

- `AUTHOR-009`、`AUTHOR-018`：暂存和导出材料与精确摘要一致，已占用的包目标不会被替换。原目录的显式覆盖由独立导入或导出工具处理。
- `AUTHOR-013` 至 `AUTHOR-015`：可从工作区一步提交，也可先准备固定请求再提交。回执由内核给出。未知时保留原请求并按原请求查询。
- `AUTHOR-003`、`AUTHOR-019`：创作指导和本地材料不授予新调用身份或执行权限。
- **关联全局不变量**：[系统不变量](../../Chrona/docs/specs/invariants.md)中的 `INV-002`、`INV-003`、`INV-010`、`INV-022`。
- **验证缺口**。尚未重新运行 real-Pi 对话审计。读取和写入的 2 MiB 实现上限与 manifest 64 KiB 文案存在差异。`checkout` 版本变动和额外工作目录、`observation-points` 下游超时、回执未知或错误路径与隐藏 I/O 原因的结构化日志缺专项验证。

## 5. 变更记录（仅记录行为级变更）

| 日期 | 涉及 ID | 变更说明 |
| :--- | :--- | :--- |
| 2026-12-05 | AUTHOR-001 至 AUTHOR-020 | 初版建立，静态核对源码及现有测试 |
| 2026-12-06 | AUTHOR-001、AUTHOR-003、AUTHOR-009、AUTHOR-010、AUTHOR-013、AUTHOR-014、AUTHOR-020 | 支持工作区一步提交与同目录修正重试，简化计划与观察声明，页面预览改为可选调试 |
