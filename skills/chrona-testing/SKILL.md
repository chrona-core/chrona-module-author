---
name: chrona-testing
description: "构建、隔离预览和逐项验收"
---

# 构建、隔离预览和逐项验收

根据对话核对用户选择的版本，有方案时用 author.proposal({id,version}) 读取原文。按约定逐项运行使用样例，核实返回值、保存结果和明确不应发生的动作。实现偏差应修复重测；承诺需要改变时提出修订，不得降低标准。区分隔离验证、尚待授权、真实投递和激活后验证。

把测试列入 build.tests。按项目锁文件执行类型检查。在工程目录运行 chrona package prepare . --cache ../cache，再用 chrona package build . ../release --cache ../cache 输出到新目录。页面构建追加 --web-sdk .chrona/web-ui/build-page.js。按项目命令测试构建包，不只测试源码。author.validate({path,runTests:true}) 检查 Author 工作区材料；本地包按工具契约补 name 和 material，选中全部源文件及产物，检查 ok、tests.ran、tests.ok 和 diagnostics.nextOffset。跳过不等于通过。诊断或日志预览不完整时，用 author.validation-report({id,offset}) 从零开始按 nextOffset 续读。diagnostics.reportId 每次返回一条 diagnostic，tests.reportId 按字节返回 content。

所有公共工具从 `module.json` 的 `protobuf.methods` 核对绑定。按 `chrona-material.json` 原样选择 `contracts/protobuf/<id>/descriptor.bin` 和 `schema/` 下所有 bundle，保留路径、原始字节和执行属性。不要在 manifest 内联描述符或 Schema。用匹配的 SDK 对整包预检，按已验证方法的输入输出编解码器测试字段缺失、显式默认值、额外字段和错误类型。展示时保留完整的 `$ref` 和 `$defs`。校验失败时检查协议和生成物后重新构建。

从生成的契约核对必填字段、枚举、互斥分支和参数说明。仅凭公开声明构造典型调用，验证返回或保存状态；对互斥参数测试各合法分支和非法混用（如预设周期另传 end），确认非法组合在处理器执行前被拒绝。业务限制另测失败且无意外写入。

页面按 preview.ts 和匹配的 CHRONA_WEB_ASSETS 在本地执行 bun run dev。使用隔离数据和模拟外部服务，验证聊天写入、页面读取与反向更新、重启持久化、错误和空态。记录未覆盖项；结束自己启动的预览。
