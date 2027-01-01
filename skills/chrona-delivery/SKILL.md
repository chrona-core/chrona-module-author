---
name: chrona-delivery
description: "准备可审核的交付、确认与激活验证"
---

# 交付待审材料

1. 对照用户要求记录入口、用法、版本、实测与未验项，说明权限变化、数据迁移和回退限制。其他应用要核实结果时优先提供只读查询；仅在已实现上报点时选入 `observation-declarations.json`。
2. 分开选取运行包和工程。`release` 是含 `chrona-material.json` 的构建目录绝对路径。`project.from` 是工程根绝对路径，`project.files` 逐个列相对文件名：配置、源码、测试、依赖清单和锁、迁移、指南、样式及完整 `proto/`、`generated/`（包括二进制 `descriptor.bin`）。保留执行属性，排除凭据、草稿、`.chrona/`、依赖目录和运行包。Git 来源记录精确提交。
3. 工具可用且用户要求交付时，调用 `author.deliver({name,release,project:{from,files}})`，省略 `to` 由 Author 在其工作区自动分配新目录。显式指定时只接受相对路径 `packages/<stage>`（`stage` 匹配 `[a-z][a-z0-9-]*`），不能传绝对路径。手选运行材料用 `material` 替换 `release`。无需先验证；若锁定前次验证，沿用原输入和 `materialDigest`。提交检查拒绝时按原因修正，不绕过；断线或结果未知只核对原操作，不重交。
4. 核对返回的 `tested`、`release`、`materialDigest`、`projectDigest`、`moduleConfig` 和 `next`。工程关联不证明可重建：从所选工程按 `chrona-testing` 在新目录重建、测试，比对材料摘要和 `build.sdk`，差异单列。

仅 Mind 明确要求且已获准时按该阶段用 `author.stage({input:{name,from,to,provenance}})`，有开发工程时附 `input.project`，手选材料附 `input.material`。暂存只做结构检查，不算实测。

## 交付不等于激活

仅当用户另行要求安装或更新且当前 Run 获准时，用 `config.read({pending:true})` 获取 `revision`、`baseline`、`pendingRevision`，再用 `config.stage({revision,baseline,pendingRevision,intent:{op:"delivery",name,package:moduleConfig.source.package,materialDigest}})` 提交原回执对应的待审变更。核对 `conflict` 和 `items`，冲突重读，不覆盖同名待办。请用户在 Web「待应用变更」预览确认。未批准不激活；确认后按可用只读入口核对 `config.status`、`modules.health` 和活动版本，另验关键功能。分别报告已交付、已批准、已激活和已验证的证据。
