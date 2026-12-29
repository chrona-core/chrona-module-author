---
name: chrona-delivery
description: "准备可审核的交付、确认与激活验证"
---

# 准备可审核的交付、确认与激活验证

按对话和 author.proposal({id,version}) 核对用户选定的行为。将实际用法、Mermaid 图源、样例和关键约定整理到 README.md 或其链接的 docs/behavior.md。逐项记录预期、实测和未验证项。不一致先修复或商量修订。排除私密内容和草稿，文档列入 project.files。

对照需求展示实际结果、版本、材料摘要、权限变化、数据迁移及回退限制。保留完整工程和版本关联，Git 使用精确提交，不以分支头代替。构建产物与源工程分开。

其他应用需核实结果时，优先复用只读工具，否则测试有明确调用边界的状态工具。仅实现了上报点时才选入 observation-declarations.json（schema 1，每项含 id、operation、trigger、source、symbol、fields、windowMs、maxCount），版本清单由 Author 生成。

普通开发用 author.deliver({name,material,materialDigest,project:{from:工程绝对路径,files:显式相对路径列表},to:"packages/<新版本>"})，沿用 author.validate 的原始材料选择和摘要。工程包含 module.config.ts、源码、测试、锁文件、构建配置、迁移和指南，使用 Protobuf 时显式列入 proto/ 和 generated/ 下的全部文件（含二进制 descriptor.bin）。排除凭据、依赖目录和运行包产物。记录返回的 release，后续非 Git 更新可用 author.checkout 的 projectRelease 和全新 workspace 恢复。deliver 只验证运行材料，不激活。用 author.restore({release,materialDigest,to:全新绝对路径}) 还原工程，从还原副本重新构建、运行测试并核实结果。缺文件就补齐后重新交付；仅导出成功不能说明可重建。

仅 Mind 明确要求且有权使用 author.stage 时传 input 包含 name、from、to、provenance 和可选 material，有开发工程时附上同格式的 project，核对返回的 receipt、moduleConfig、next。Mind 遵循当前任务的 delivery-prepare 流程。

Chat 用户要求安装或更新时，先 config.read({pending:true})，取 revision、baseline、pendingRevision，调用 config.stage({revision,baseline,pendingRevision,intent:{op:"delivery",name,package:moduleConfig.source.package,materialDigest}})，使用 author.deliver 原样返回的路径和摘要。仓库应用用 intent:{op:"install" 或 "update",names:[name]}。检查 conflict 和 items，同名待办不覆盖，冲突时重新读取。告知用户在 Web 顶部「待应用变更」预览并确认，不调用 config.apply 发布。确认后核对 config.status、modules.health、活动版本和关键功能；阶段回执、待审核与实际运行分开报告。
