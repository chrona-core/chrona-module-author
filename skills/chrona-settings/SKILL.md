---
name: chrona-settings
description: "声明设置、凭据与最小调用权限"
---

# 声明设置、凭据与最小调用权限

`host.openSettings?.()` 是可选的轻量偏好入口，只用于开关、数值、枚举、短列表等简单配置。账号管理、授权、连接检查和复杂规则由应用用 `@chrona/web-ui` 在业务页组织，不为这些流程扩展通用抽屉。可按字段嵌入 `ModuleSettings` 复用校验和受控凭据操作；若无需工作页齿轮，在 `settings` 工具返回的视图顶层声明 `pageSettings: false`，不影响系统应用详情。

settings 示例：limit:{schema:z.int().min(1).default(20),title:"每页数量",apply:"next-task"}。按生效时机选择 reload、restart 或 next-task，在处理器读 ctx.params，基础配置优先复用声明式设置。凭据单独声明 secrets，按需申请 secrets.get 或 secrets.token，通过 chrona.secret 或 chrona.token 使用，禁止写入指南、日志、配置示例或测试快照。OAuth scopes 放在对应凭据声明中，不设顶层 scopes。permissions.uses 优先写 module.tool，避免 module.* 或 *。仅内核治理工具才申请 admin，仍需对应 uses 和审批。解释新增权限与生效影响。
