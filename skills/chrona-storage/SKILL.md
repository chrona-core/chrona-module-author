---
name: chrona-storage
description: "持久化、共享业务数据与升级迁移"
---

# 持久化、共享业务数据与升级迁移

在 data.storage 声明资源，例如 documents:{kind:"tree",area:"content"} 用于用户文件；内部状态用 data 区。通过 chrona/storage 的 storage.resource("documents","tree") 取路径，不把用户数据写到运行包或临时目录。聊天与页面共用服务端读写函数，校验标识和路径。升级前核对 data.schema，格式变更用 data.migrate 指向工程根目录迁移脚本，打包其依赖，先在旧数据副本验证成功、失败恢复、重启和重复执行。不要清空旧数据绕过迁移。
