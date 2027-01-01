# Chrona 页面工程

默认是双语清单，`src/App.tsx` 提供增删改查，`index.ts` 使用服务端 KV。布局、只读侧栏和改业务的文件顺序见 [AGENTS.md](AGENTS.md)。以下命令均从工程根执行，使用独立父目录，`../release` 必须是新目录。

## 修改协议后

原样模板已有生成物。改动 `proto/` 后，用匹配的 Chrona 源码和已备好的生成工具（`CHRONA_ROOT` 为该源码根目录）运行：

```sh
bun --no-install "${CHRONA_ROOT:?}/scripts/protobuf/generate.ts" --input proto --out generated
bun --no-install "${CHRONA_ROOT:?}/scripts/protobuf/generate.ts" --input proto --out generated --check
```

同步方法绑定、实现和测试；不要手改 `generated/`。

## 离线目标与构建

先取得本次核准的完整 Web 运行包。`SDK_DIGEST_1` 填其运行材料摘要，`SDK_DIR_1` 填整包绝对路径。变量只传值，不授予权限。缺包或摘要不符就保留工程并请求正确材料，不用活动版本或目录查询结果替代。仅当宿主明确为本次调用提供在线目标时才走宿主路径，不混用离线绑定。

```sh
chrona package sdk . --sdk-package "web@${SDK_DIGEST_1:?}=${SDK_DIR_1:?}"
chrona package prepare . --cache ../cache
chrona package build . ../release --cache ../cache --sdk-package "web@${SDK_DIGEST_1:?}=${SDK_DIR_1:?}"
(cd ../release && bun --no-install test.ts)
```

`prepare` 准备锁定依赖缓存。工程中另有匹配锁文件的开发依赖和 TypeScript 时，用 `tsc -p .chrona/tsconfig.json` 检查类型。核对 `.chrona/sdk.json` 的 `imports.web` 与 `../release/chrona-material.json` 的 `build.sdk.imports.web`，确认摘要、入口和运行时一致。修复后用新输出目录重建、复测。

## 可选界面预览

在具备开发依赖的工程中运行 `CHRONA_WEB_ASSETS="${SDK_DIR_1:?}" bun run dev`，打开打印的本地地址。预览固定读取 `../release` 的页面和样式，修改后重新构建并重启预览。身份、工具和内存数据均为模拟；真实登记、授权、重启持久化须另行联测。

交付时分开保存工程与运行包；工程含源码、锁、完整协议和生成物、测试及文档，排除 `.chrona/`、依赖目录和凭据。可用时按 `chrona-delivery` 准备审核材料，未批准不激活。
