# 当前对话 Agent 创作与固定材料提交

当前 Agent 在已有 Run 中实现、构建和测试。新建可用 `author.template`。已有应用可用 `author.checkout({moduleId,hash,to:"git"})` 打开持久仓库，使用精确活动 hash 和返回的 `sourceCommit` 核对基线。已有材料也可用原 `to: "sources/<workspace>"` 和可选 `workspace` 导出。已登记但没有活动版本时，使用手头的工作区源码。

使用 Git 交付时，选定完整的小写提交 ID，在 `author.submit` 的 `item.commit` 传入，省略 `material`。如果提交已在内核应用仓库，`item.dir` 可用 `sources/<app>`。从自选目录导入时，用 Git checkout 或 bare repo 的绝对路径作为 `item.dir`。保留原请求键、回执、`member.sourceCommit` 和 `member.hash`。后续核对活动版本使用 `activeHash`，恢复整个软件组合时选择历史代际，调整个别应用时修改声明或锁并发布新的完整代际。 [Git 操作说明](../README.md#current-conversation-git-workflow)

使用材料交付时，运行对应的构建与 `bun test.ts`，然后调用 `author.submit`，传入 `{item,material,requestKey?}`。在 `item.intent` 写明本次改动和需要保留的行为。`PLAN.md` 可选，选入时只需非空 UTF-8 文本。有观察点时选入 `observation-declarations.json`，Author 生成或核对 `observation-points.json` 制品及摘要。没有点时可省略观察声明。页面的本地预览和截图可用于调试。

Author 在发布选定文件前核对材料，解析目标及活动基线，并向内核提交精确摘要。内核核对真实调用方、目标与材料摘要，写入并返回唯一回执。内核异步检查，首次启用、新增权限或凭据、升级数据 schema 时生成审批。符合条件的已有应用更新自动激活。Agent 可以在报告回执后结束本轮。Mind 可用 `author.stage` 冻结审查包，由协调器按原 Run 的暂存证明调用 `author.submit-admitted({admissionId,requestKey,item})`。遇到未知结果，用原 `requestKey` 查询 `author.receipt`。实际业务测试、审批和激活分别核对。

## 以下为历史记录

> 当前状态：Coding 与 coding-web 已退役，包含旧 work-v2；当前 Chat 独立拥有会话与执行记录。本文的 Coding/Editor 接口、源码路径、验收和部署描述仅作历史记录，不是现行接入指引。详见[Coding 退役说明](coding-retirement.md)。

状态：当前源码增加了聚焦创作指引和可经现有文件工具保存的验收工作表；此修复未部署、未调用真实模型。下文「历史验证」「本地部署（历史）」记录的是此前 3112 版本，不能证明本次修复已部署或通过真实产品验收。

用户已批准使用当前对话的 Agent 编写应用，并通过 Author 提交，沿用现有候选检查与审批。Author 不需要另起模型执行器；本轮不新增内核 API、执行队列或权限。现有内核仍为五个公开命名空间、32 个工具。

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
