---
name: chrona-develop
description: "新建、修改和维护 Chrona 应用"
---

# 从用户要做的事开始

确认入口、典型输入、可观察结果和必须保留的数据。先看当前 Run 的工具目录；可用时用 `modules.list`、`modules.describe` 核对已有应用能否复用。只调用本次获准的工具，缺能力就说明卡在哪一步、需要什么。只有需要讨论方案且可见时才读 `chrona-workflow`；开发不以它为前提。

## 选工程

- **续做**：先核对原工程路径、版本和未提交修改，原地继续。
- **新建**：`author.template({name, description, variant, to})`，无界面选 `"tool"`，需要 Web 页面选 `"page"`。`to` 用尚不存在的绝对路径，父目录须已存在且路径中不能有符号链接；省略则按 `files[].path` 写出 `content`，将 `encoding: "base64"` 解码为原始字节。按 `next` 准备环境，替换示例业务和测试。
- **修改活动应用**：从 `modules.describe` 取 `id`、`activeHash`，用 `author.checkout({moduleId:id, hash:activeHash, workspace})`，`workspace` 为全新绝对路径，省略 `to`。返回 `repository` 时核对 Git 的 `sourceCommit` 和本地改动；返回 `workspace` 时用恢复的工程。只有 `projects.items` 时尚未恢复：多项请用户选择，再带选中项的 `project:{release,projectDigest}` 和新目录取回；零项请用户提供对应源码。版本冲突重新核对，不用运行包或空模板替代工程。

## 按改动选指南

先看工程的 `AGENTS.md`（如有）、`module.config.ts` 和测试。保留锁文件、设置、迁移与已有行为；业务限制以用户要求和领域规则为准。

- 新增工具、改协议或调用其他应用：`chrona-tools`。持久化或迁移：`chrona-storage`。设置、凭据与权限：`chrona-settings`。定时任务：`chrona-scheduling`。
- 页面：可用时读 Web 的 `chrona-web`。页面与聊天共享业务逻辑，分别验权限。
- 准备 SDK、构建、修复与复验：`chrona-testing`。准备审核材料：`chrona-delivery`。开发或交付不授权激活。
