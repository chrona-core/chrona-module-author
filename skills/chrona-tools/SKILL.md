---
name: chrona-tools
description: "声明工具、复用应用能力和发布指南"
---

# 声明工具、复用应用能力和发布指南

## 设计输入契约

新建 tool 模板的公开契约在 `proto/`。用 service 的 unary RPC 注释说明用途和读写效果，字段注释说明单位与省略行为。需要区分缺失和空串时用 `optional string`，必传再加 `[(buf.validate.field).required = true]`。在 `module.config.ts` 的 `tools` 中引用生成的 `method: EchoService.method.execute`，保留路由名、权限、可见性与重试策略。不要重复填写 description、input 或 output。处理器接收并返回 ProtoJSON 对象。

修改协议后，用匹配的 Chrona 生成器在工程根运行 `--input proto --out generated`，再追加 `--check` 核对。提交 `proto/`、`generated/` 全部文件和锁文件。不要手改生成的 TypeScript、描述符和 JSON Schema。

## 维护旧工具

页面模板和尚未迁移的工具继续使用原声明。工具描述说明何时用、何时不用、读写效果。字段用 Zod 限定范围和枚举，.describe() 补充单位、来源、格式与省略行为，例如 cents: z.number().int().positive().describe("人民币分，28.50 元传 2850")。可省略的筛选条件不要要求传空串。

互斥选项用对象内的 z.union 表达，不把相互依赖的值拆成平级可选字段。例如预设周期不能另传日期，就不要声明 period、start?、end? 三个字段：

```ts
const input = z.strictObject({
  period: z.union([
    z.enum(["today", "week", "month"]),
    z.strictObject({ start: z.string(), end: z.string() }),
  ]).describe("本地预设周期，或起止日期 YYYY-MM-DD，含两端，开始不得晚于结束"),
});
```

根输入保持对象。能用结构表达的限制不要留给处理器、文字或 Skill。工具输入和设置不能用 .refine()、.superRefine()、.trim()、.transform() 等无法保存到静态契约的逻辑。日期有效性、先后关系和当前状态等在处理器校验，返回可纠正的错误。

## 实现与复用

在 index.ts 用 defineHandlers<typeof config>，直接返回符合 RPC 响应或旧工具 output 的结果。按实际效果声明 readOnly；仅安全重试时声明 idempotent。需确认用 policy:"ask"；agent:"explicit" 仅显式选择，"never" 禁止委派。查当前工具目录和契约，按 dependencies 声明接口、版本和 uses；发现不等于授权。

## 是否发布 Skill

根据使用复杂度决定是否创建 Skill。工具本身容易理解就不创建；先修正工具定义，只有仍难理解的用法（如跨工具的选择条件、执行顺序与失败恢复）才写入指南。在 defineModule 中声明 `skills: [{name, description, entry}]`。静态文件路径为 <name>/SKILL.md，开头用两行独立的 --- 包围 YAML frontmatter，name、description 必须与声明一致。正文为公开 UTF-8 Markdown，不放秘密或审批指令。动态指南改用 runtime.register、permissions.uses 中的 agent.skill-set 和 on("register")，一次提交完整 skills 数组，每项含 name、description、content；空数组撤回。不要与静态声明混用。
