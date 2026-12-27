# 构建、隔离预览和逐项验收

按模板 next 及项目锁文件在当前 Run 的工程执行类型检查。在工程目录运行 chrona package prepare . --cache ../cache，再用 chrona package build . ../release --cache ../cache 输出到新目录。页面构建追加 --web-sdk .chrona/web-ui/build-page.js。按项目命令测试构建包，不只测试源码。author.validate({path,runTests:true}) 检查 Author 工作区材料；本地包按工具契约补 name 和 material，选中全部源文件及产物，检查 ok、tests.ran、tests.ok 和 diagnostics.nextOffset。跳过不等于通过。

页面按 preview.ts 和匹配的 CHRONA_WEB_ASSETS 在本地执行 bun run dev。使用隔离数据和模拟外部服务，验证聊天写入、页面读取与反向更新、重启持久化、错误和空态。记录未覆盖项；结束自己启动的预览。
