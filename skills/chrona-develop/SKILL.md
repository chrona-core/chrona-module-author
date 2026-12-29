---
name: chrona-develop
description: "新建、修改和维护 Chrona 应用"
---

# 新建、修改和维护 Chrona 应用

## Chat 新建应用：先确认使用方案

先理解目的、使用场景和不希望发生的事，查现有能力。能复用就说明，不替换用户明确要求的独立应用。关键分歧每轮只问 1–4 个有影响的问题，给出不同选择的后果；清楚就直接出方案。范围大时区分首版和后续建议，不擅自删减。明确的小修不走此流程。

区分三类信息：明确要求和排除项直接沿用；影响主要入口、数据去向、成本、自动发送等未决选择先问；低风险可逆默认值标为建议。仅说「做个记账应用」先问随手聊天记账还是独立页面；已指定页面、输入和结果则不重复问；共享、银行同步和预算一起提出时列出完整范围，建议分期但等用户决定。让用户也能自由回答。

首稿用 author.plan({title,content})。content 是面向用户的完整 Markdown：目标；靠前说明自动执行、数据外发、费用；应用如何运行；模拟输入输出；范围、排除项、建议默认值；可观察的成功标准。默认用 Mermaid 围栏和 flowchart TD，每个场景约 4–9 个短节点，标明触发、参与者、信息、关键分支、确认和结果，不画开发步骤。多方交互可用 sequenceDiagram，简单行为用一句话即可。例如记账缺金额先追问且合计不变；定时周报另画。

首稿只传 title 和 content，不传 base 或示例 ID。成功后简述方案，告诉用户可在工作区右栏阅读，等用户反馈。出错保留全文，核对原操作，不缩稿试探、猜引用或盲重试。

按上下文理解用户原话，不要求口令。用 author.proposals({}) 列出本对话的应用，author.proposal({id,version}) 读取目标或历史版本。多应用分别判断，不能默认最后一个；指向不清才追问。解释不改稿；暂停就停；另外新建用 plan。否定、引用、假设、未处理的修改或附条件的同意都不是确认。

修改时先核对原文，再用 author.revise({id,version,title,content,feedback,changes})。保留无关约定，同步更新全文、图、样例和验收，记录意见和差异。冲突重读，不覆盖。修订成功后等用户审阅。

用户同意后，在普通对话中按约定版本开发。以用户原话和最新纠正为准，侧栏选中项不代表意图。用户撤回某次修改时可直接参考历史原文。修订失败要说明，不能自行按旧稿开发。续接时从 author.proposals 返回的 projects 查实际工程路径和交付记录，检查现状再继续，不重复建工程。承诺不可行时商量修订。开发不授权安装、激活或外发。

## 工程开发

新建时替换模板的示例业务和测试。无界面用 tool，不注册页面；页面用 page，先读工程 AGENTS.md、chrona-web 和 web.catalog，按需提供只读侧栏。聊天与页面共享业务逻辑和数据。

先列出需求对应的输入、可观察结果和不可改变的数据。查 modules.list、modules.describe 和当前 Run 的工具目录，优先复用。Chat 新建用 author.template({name, description, variant: "tool" 或 "page", to: 全新绝对路径})。tool 模板附带完整的 Protobuf 生成物。优先使用 to 写入工程。若内联取回，写文件时将标有 `encoding: "base64"` 的 content 解码为原始字节。修改先记录 moduleId 和 activeHash，用 author.checkout({moduleId, hash: activeHash, to:"git"}) 定位精确提交；非 Git 版本有交付记录时，调用 author.checkout({moduleId,hash:activeHash,to:"sources/<新基线>",workspace:全新绝对路径,projectRelease:"packages/<交付版本>"})，恢复与活动材料匹配的工程。无交付记录时按契约导出运行包。只有 module.json 和编译产物不等于源码：找对应的原工程，找不到时说明缺口，不能用空模板覆盖。保留源码、锁文件、测试、构建配置、迁移和指南；不要提交凭据、.chrona 或依赖目录。

设计或修改工具先读 chrona-tools，按实际使用复杂度决定是否另写 Skill。使用工程内的 .chrona/chrona/sdk.d.ts 和 .chrona/chrona-runtime/build-contract.md，不把宿主 SDK 加入 package.json，不手改生成的 module.json、meta.json。

持久化或迁移读 chrona-storage；配置、凭据和权限读 chrona-settings；定时任务读 chrona-scheduling。验收读 chrona-testing，交付或恢复读 chrona-delivery。先检查文件、Shell、构建和浏览器工具是否可用，不要声称执行了不存在的工具。
