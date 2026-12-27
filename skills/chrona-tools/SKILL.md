# 声明工具、复用应用能力和发布指南

module.config.ts 用 defineModule 声明 tools，例：lookup: { description: "Read an item by ID", input: z.strictObject({id:z.string()}), output: z.strictObject({title:z.string()}), readOnly:true }。index.ts 使用 defineHandlers<typeof config>，直接返回符合 output 的结果。让页面和聊天调用同一个业务函数。只对可安全重试的操作声明 idempotent；对需确认的操作声明 policy:"ask"。agent:"explicit" 仅显式选择，"never" 禁止委派。

从当前目录查实际工具和契约，按 dependencies 声明所需接口、版本和 uses。不要把发现当作授权。发布自己的指南可在 defineModule 中添加 skills:[{name:"ledger-help",description:"记账分类时使用",entry:"skills/ledger-help/SKILL.md"}]。正文为公开 UTF-8 Markdown，不放秘密或审批指令。动态指南改用 runtime.register、permissions.uses 中的 agent.skill-set 和 on("register")，一次提交完整 skills 数组，每项含 name、description、content；空数组撤回。不要与静态声明混用。
