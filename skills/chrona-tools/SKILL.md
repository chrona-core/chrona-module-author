---
name: chrona-tools
description: "声明工具、复用应用能力和发布指南"
---

# 声明工具、复用应用能力和发布指南

从用户会说的一句话推演到可核对的结果。先判断需要真实数据、授权操作、确定性计算还是跨应用复用，区分已有能力与缺口。按 **工具本身设计 ＞ 工具短描述 ＞ Skills ＞ 工具长描述** 解决歧义。用业务动作命名工具。用户提供业务选择，程序推导内部参数；核对条件不能变成修改指令。

用户只给名称时，在授权范围内定位对象。精确编号可用于消歧，仍需核对所属范围。不要猜填未指定的可选字段，影响写入的省略行为写在对应字段上。核对公开参数名与示例，尤其是从 proto 转换的字段名。汇总只返回所需结果，区分读旧结果与重新取数。

## 设计输入契约

tool 和 page 模板的公开契约在 `proto/`。用 service 的 unary RPC 注释首句说明何时选它、与相近工具的区别及关键读写效果，后续按需补充特殊用法，字段注释说明单位与省略行为。需要区分缺失和空串时用 `optional string`，必传再加 `[(buf.validate.field).required = true]`。在 `module.config.ts` 的 `tools` 中引用生成的 `method: EchoService.method.execute`，保留路由名、权限、可见性与重试策略。不要重复填写 description、input 或 output。处理器接收并返回 ProtoJSON 对象。

改了 `proto/`（包括注释）后，在应用工程根运行下列命令。`CHRONA_ROOT` 指向匹配版本且已备好生成工具的 Chrona 源码根目录；缺工具时请求匹配的工具链。原样模板已含生成物。

```sh
bun --no-install "${CHRONA_ROOT:?}/scripts/protobuf/generate.ts" --input proto --out generated
bun --no-install "${CHRONA_ROOT:?}/scripts/protobuf/generate.ts" --input proto --out generated --check
```

核对 `generated/ts` 的方法名，同步配置、处理器、调用方和测试。检查差异时修协议源并重新生成，不手改 TypeScript、描述符或 Schema。

互斥选项用 oneof，必须选一个时核对空输入也被拒绝。一起出现或一起省略的字段可放入可选消息，内部标必填。区分省略、有效空值、显式 false 和零。用生成的 Schema 确认约束生效；日期先后、权限、归属和当前状态在执行时再核实。不要将对象序列化到字符串字段。

Schema 同时要拦住明确非法的组合、容纳合法的例外。不要把常见样例当成穷举，也不要把单次输入的类型范围照搬到合计、余额或返回值。先推演多次合法操作的结果，再选能准确往返的类型；不要把实现选型写成用户必须接受的上限。

## 设计返回契约

让调用方无需解析提示文字就能判断结果。按业务区分已变更、未变、待选择和部分失败，为各分支约束必要事实。例如查到时带记录，歧义时给可区分的候选且不写。错误说明如何修正。若空对象也能冒充成功，检查返回字段的必填和分支约束。

## 实现与复用

在 index.ts 用 defineHandlers<typeof config>，直接返回符合 RPC 响应 的结果。按实际效果声明 readOnly；仅安全重试时声明 idempotent。需确认用 policy:"ask"；agent:"explicit" 仅显式选择，"never" 禁止委派。查提供方契约，在 `dependencies` 用 `应用名.契约名` 声明版本和实际调用的 `uses`，从 `.chrona/chrona/sdk.d.ts` 核对调用签名。发现不等于授权，普通应用不申请通配或通用可信入口。

## 是否发布 Skill

根据使用复杂度决定是否创建 Skill。常规调用靠工具结构与短描述即可完成时，无需另写指南。指南聚焦领域判断、跨工具顺序和失败恢复。在 defineModule 中声明 `skills: [{name, description, entry}]`。静态文件路径为 <name>/SKILL.md，开头用两行独立的 --- 包围 YAML frontmatter，name、description 必须与声明一致。正文为公开 UTF-8 Markdown，不放秘密或审批指令。动态指南改用 runtime.register、permissions.uses 中的 agent.skill-set 和 on("register")，一次提交完整 skills 数组，每项含 name、description、content；空数组撤回。不要与静态声明混用。
