# 当前对话 Agent 创作与固定材料提交

当前 Agent 在已有 Run 的工作区实现、构建和测试。新建可用 `author.template`，升级用 `author.checkout` 指定应用 ID、活动版本、`to` 和可选的 `workspace`，检出精确基线。已登记但没有活动版本时，使用手头的工作区源码。

编码前先在构建工作区编写 `PLAN.md`：明确原始目标与模块角色（`Archetype: Headless Tool | Background Watcher | User-Facing App`，纯给 Agent 或其他模块调用的工具无需业务主页面），在 `## Architecture & Capability Map` 下绘制紧凑的 Mermaid 能力与交互架构图，在 `## Self-Audit` 下完成 `Day-1`（首次配置/空状态/当场验证）、`Day-7`（按角色核对查询纠错、幂等与明确错误码、暂停/恢复/取消、列表筛选或页面与工具双端对齐）及 `Anti-Bloat`（明确排除非必要的过度设计）自审，并列出可验证的结果清单。若需求存在方向歧义或涉及外部账号/计费/不可逆副作用，先向用户展示规划确认；目标清晰时简述规划依据后直接实现。交付前勾选已验证结果并在 `## Verification` 记录实际测试与未验证边界。

功能初验后，Agent 审查本次新增或改动的用户流程，实现并测试合适的上报点。工作区提交或暂存时将 `PLAN.md` 与 `observation-declarations.json` 选为源码。没有合适的点时交付空 `points` 数组，并在 `rationale` 简述审查范围和理由。Author 在导入快照中校验 `PLAN.md`（角色、架构图、自审、清单及验证记录），并生成或核对 `observation-points.json` 制品及摘要。实际实现和测试结果由 Agent 记录。

用 `author.prepare-submission` 选择源码与制品。Author 查询目标及活动基线，检查快照并返回固定请求。把结果原样传给 `author.submit`。内核核对真实调用方、目标与材料摘要，写入并返回唯一回执。内核异步检查，首次启用、新增权限或凭据、升级数据 schema 时生成审批。符合条件的已有应用更新自动激活。Agent 可以在报告回执后结束本轮。Mind 用 `author.stage` 的 `material` 参数完成同样的选择和导入，协调器在取得原 Run 的暂存证明后提交。遇到未知结果，用原 `requestKey` 查询 `author.receipt`。实际业务测试、审批和激活分别核对。

## 以下为历史记录

> 当前状态：Coding 与 coding-web 已退役，包含旧 work-v2；当前 Chat 独立拥有会话与执行记录。本文的 Coding/Editor 接口、源码路径、验收和部署描述仅作历史记录，不是现行接入指引。详见[Coding 退役说明](coding-retirement.md)。

状态：当前源码增加了聚焦创作指引和可经现有文件工具保存的验收工作表；此修复未部署、未调用真实模型。下文「历史验证」「本地部署（历史）」记录的是此前 3112 版本，不能证明本次修复已部署或通过真实产品验收。

用户已批准使用当前对话的 Agent 编写应用，并通过 Author 提交，沿用现有候选检查与审批。Author 不需要另起模型执行器；本轮不新增内核 API、执行队列或权限。现有内核仍为五个公开命名空间、32 个工具。

## 实际路径

1. 当前对话 Agent 通过已有的真实入口身份发现工具与当前批准的 Author moduleId/hash，并确定完整目标及更新时的活动基线。
2. `author.prepare` 返回当前目标、材料准入草案和开发说明。
3. 真实 owner 入口经 `modules.admit-candidates` 签发绑定当前 Author 提交身份、全部目标和精确基线的一次材料准入。Author 自身不具备签发权限。准备结果中的身份不是授权证据。
4. 当前 Agent 使用 `author.write/read/list` 编写和检查 Author 私有源码。更新已有应用时可通过 `author.source` 读取准入覆盖的精确基线。必要时 `author.stage` 整理材料。
5. `author.submit` 以实际 Author 模块身份转交整个固定集合。内核冻结材料、保存唯一回执并进入检查；调用参数不能冒充模块身份。
6. `author.receipt` 使用精确 receiptId 或 admissionId/requestKey 查询检查与审批。丢失回复时保留原 key，不自动换 key 重投。通过检查、批准与实际激活各有独立证据，pending 不表示完成。

当前 Run 的权限、工具目录、租约、取消、期限及预算继续生效。材料准入仅授权材料提交，不授权新的模型执行；无需把两者绑定成第二套执行授权。普通无 owner 权限的入口不能借此签发准入或调用 owner 工具。

## 继续未完成的交付

按实际需求检查业务结果。发生中断或等待审批时，保留原回执和待完成的检查，以便继续同一任务。

## 历史修改

移除 Author 返回的 `execution.supported:false` 和“缺少受限执行器”的阻断说明。`prepare` 输出及 Manifest schema 同步为材料准备结果，prompt 指明当前 Agent 继续创作、真实入口签发准入、Author 实际身份提交的分工。同步普通 Author 测试、根策略测试及当前边界说明，保留现有提交、检查、审批与数据损失守卫。

## 历史验证

- 根类型检查 `bun run typecheck` 通过。
- 当前改动的 lint 检查 `LINT_RATCHET_BASE=HEAD bun run lint` 通过，4 个已跟踪代码文件没有增加告警；新增集成测试单独运行 ESLint，通过。默认 lint 基线包含此前合并的其他改动，会因那些文件的已有告警失败；本轮没有修改那些文件，也不将默认全量 lint 记为通过。
- 官方逐文件测试运行器验证 Author 策略、Author 离线 SDK、native SDK 路由、源码导出与 SDK 构建：5 个文件，15 项通过、0 失败，日志 `/tmp/chrona-author-current-focused.log`。
- 新增 `author-conversation-submission.bun.test.ts`：1 项通过，172 个断言，日志 `/tmp/chrona-author-conversation-proof.log`。该测试与三个相邻回归文件合跑共 28 项通过、477 个断言；这些结果存在重叠，不相加为独立覆盖数。
- 实际创建已认领的 Agent Run，并通过 `contextRunTools` / `callContextTool`、真实 Author SDK 子进程、材料冻结、真实候选检查、组审批和同一代激活验证整个路径。一个已有应用与一个新应用同时提交；覆盖实际 issuer/submitter 身份、错误提交者、越界或变化目标集、原 key 重放、变更材料冲突、冻结后源文件变化，以及已有应用临时数据保持不变。
- 独立只读审查没有发现阻断问题。`git diff --check` 通过。

Author 离线发布材料已同步，其他应用的受版本控制发布包保持原样：

- Author Git commit：`84d06be1501c8c39f1fb8d7aba67397b74548da4`。
- `author.bundle` SHA256：`89d3a37c79162724be83d9027562b3545f1981ae6708328d206c3471f32ec4a6`。
- 从 bundle 的 `main` 克隆后核对 commit、SHA256，并将全部 10 个文件与最终源码及许可证逐字节比较，通过。

实现验收使用临时 SQLite 和离线测试材料；没有调用真实模型，没有自动提交此前播放器需求。用户随后明确授权部署，部署仅执行 Author 的受检更新。隔离测试证明工具与提交路径接通，不证明真实模型一定会正确创作。
