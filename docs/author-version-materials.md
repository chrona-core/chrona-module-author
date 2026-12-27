# Author 通用版本材料与运行产物

Store 可通过 Author 从指定 Git 提交构建运行产物。Git 和材料的工具操作见 [Author 开发流程](../README.md#current-conversation-git-workflow)。构建与回滚细节见 [SDK 构建合同](../../Chrona/packages/app-sdk/build-contract.md)。

> 以下保留旧材料工作流、发布记录和验收背景。Coding 与 coding-web 已退役，包含旧 work-v2。当前 Chat 独立拥有会话与执行记录。详见 [Coding 退役说明](coding-retirement.md)。


## 开发与材料交接

当前对话 Agent 使用已有工作区和文件、命令工具开发、安装开发依赖、编译与测试；这些动作仍受该 Run 的授权、预算和停止机制约束。Author 不拥有编译器，不增加分语言构建工具，也不另启 Agent 或执行队列。

Author 导入明确选定的源码和运行产物，计算文件摘要，形成完整版本材料。源码包含后续修改所需的源文件、依赖锁、构建脚本、资源与 `.gitignore`。`.gitignore` 是开发文件，不是发布清单；被它忽略的二进制仍可明确选为运行产物。

源码存入现有模块 Git 历史。运行产物独立保存在不可变、按内容摘要寻址的存储中。Git 内的版本材料记录绑定产物路径、摘要与执行属性，因此运行文件变更也会改变该版本的源码提交。Web 自身的发行材料也采用此方式：生成的 `pages.js`、`style.css` 作为运行产物，完整前端源码、锁文件、构建脚本及材料记录留在 Git，离线安装校验并恢复相同字节。基础样式单独保存在 `src/base.css`，构建脚本不依赖仓库外的契约文件；隔离源码克隆可用离线依赖重建两份产物并核对摘要。源码与产物同时存在、构建记录被保存，都不证明产物已独立重建验证。

## 版本记录

提交目录中的 `chrona-material.json`：

```json
{
  "schema": 1,
  "source": ["module.json", "src/main.c", "build.sh", ".gitignore", "test.ts"],
  "artifacts": [
    {"path": "bin/player", "sha256": "<实际文件的 SHA-256>", "executable": true}
  ],
  "build": {
    "commands": ["./build.sh"],
    "toolchain": "由构建者记录的编译器及版本",
    "target": "linux-x64"
  }
}
```

记录本身随源码保存，不在 `source` 中重复列出。源码和产物路径互斥；源文件与运行文件相同的解释型项目可以只在源码中保留一次。没有记录的既有解释型应用继续使用原来的材料检查路径。

提交先固定完整材料，再暴露给候选检查。实际检查、安装、回滚与导出都取回精确版本的运行材料，校验摘要并恢复声明的执行权限。旧版本恢复不依赖临时重新编译；缺失或损坏的产物直接失败，不能换用最新构建结果。

## 导入、导出与限制

`author.import` 接受 `{input: {from,to,source,artifacts,build}}`。`from` 是明确的绝对工作目录；`to` 是全新的 `sources/<workspace>`。`source` 显式列出源码路径；`artifacts` 列出 `{path,executable?}`，Author 读取实际字节并计算 SHA-256，执行标记须与工作文件一致。返回 `{path,record,files,bytes,materialDigest}`。

`author.export` 接受 `{input: {path,to}}`，从 Author 源码目录或阶段材料导出到全新的绝对目录，返回 `{path,to,files,bytes,materialDigest}`。旧版本先通过已获准的 `author.source` 取回精确版本，再导出；不会自动选择最新版本或覆盖工作目录。

显式材料最多 199 个源码文件，加一份记录共 200 个，字节总和不超过 2 MiB；最多 1000 个产物，每个最多 64 MiB、合计最多 256 MiB。文本 `author.write/read` 支持 2 MiB 单文件，读取通过 `nextOffset` 分页。二进制使用导入/导出。开发目录如 `.cargo` 可明确选入，`.git`、路径穿越、链接及特殊文件被拒绝。安装依赖目录 `node_modules/.venv/.chrona` 不属于提交材料。

快照会在读取结束时重核所选文件和祖先目录，防止混合版本。检查后和实际启动前验证完整安装树及摘要；允许依赖安装目录，拒绝未声明的额外程序文件。缺失的已批准版本目录先在私有目录重建材料和锁定依赖，校验完成后再以不覆盖方式原子发布；已有损坏目录保留并拒绝启动。制品完整写入私有临时对象后原子发布，已有损坏对象保留并拒绝使用。当前原子不覆盖发布依赖 Linux `renameat2(RENAME_NOREPLACE)`；不支持该机制的宿主会失败，未验证其他平台。

## 启动契约

既有脚本 `entry: "index.ts"` 保留。新增对象形式：

```json
{"entry": {"path": "bin/player", "args": []}}
```

直接运行模块内的固定文件。需要宿主解释器时显式声明：

```json
{"entry": {"path": "dist/player.jar", "runtime": "java", "args": ["-jar"]}}
```

解释器必须已在宿主提供。命令按程序与字面参数启动，不经 shell 字符串展开。运行进程继续使用原有认证 IPC、环境处理、后代进程监督、取消和实际停止证据。声明启动方式不等于实现了 SDK 协议，应用仍需通过真实启动与协议检查。

## 后续修改与权限

Author 获取准确基线、导出到新工作目录；Agent 修改源码、重建并检查产物后，按[当前对话交付流程](author-current-conversation.md)提供配置声明供用户审核。

候选材料的真实调用者、目标和基线校验、既有数据保护、审批、凭据及实际停止规则保持有效。没有新增公共内核工具或语言专用编译服务。

## Web 组件指导

入口 Agent 指导：普通应用在自身 activated 生命周期中调用 `web.page-set`，直接登记可信 JavaScript/CSS、props 与工具引用。React / TSX 编译时将 `/pages.js` 作为 external，共享 Web 运行时。登记绑定实际身份、活动版本和页面 revision；页面直接在 Web 同页执行，无 iframe 或沙箱隔离。回调保留工具合同校验，卸载时释放媒体、对象 URL 和监听器。

## 验证



根 TypeScript 与 `LINT_RATCHET_BASE=HEAD bun run lint` 通过；依赖方向检查 0 错误、40 个既有警告，没有放宽规则。构建资源与离线 Git 测试共 12 通过，其中 Web 源码独立克隆、离线安装依赖、重建产物并逐摘要核对已通过。API 官方完整运行 19 文件、104 通过、0 失败。浏览器组件最终验收 45/45 通过、源码漂移为空，三种视口实际选择本地 WAV 并播放/暂停，使用真实页面实现及有限清单夹具，不是已安装播放器或真实模型验收。


## 发布材料与全新安装验收

Linux x64 二进制：`dist/releases/chrona-linux-x64/chrona`；SHA-256：`90692e552f79e0ee7a9a634f3626fb233348e3e6668a105b8fd8f20e9d8ae5d7`。

配置中的 14 个模块离线源码克隆均校验通过。追踪资源仅更新 Author、Web、MCP、QQ 的 bundle 与元数据条目，其余 10 项保持原追踪内容；完整二进制使用隔离生成、与各自源码一致的全套离线材料构建。

| 应用 | 当前离线源码提交 |
| --- | --- |
| Author | `0213d1c839450a1f465893e12941fe9e653194f3` |
| Web | `16034e497bd7437c0fa5937f4f7a43ef38071f3b` |
| MCP | `82943ef2bd4d7efe435b43433fb59d57f90a8d41` |
| QQ | `4c7d8d6cf34b5ca1b5ac186fcdecf4d43ea188e0` |

实际二进制在全新临时数据库、私有依赖缓存和禁止网络的安装器包装下完成安装与候选检查；需要批准的候选按精确身份/哈希批准，再核对活动版本及真实调用能力。按需应用可处于正常 idle 状态；Author 根目录读取和 Coding 项目列表读取用于观察实际工具能力，不把进程存活直接当作业务验收。


验收边界：发布包验证了对象 entry 的 Author 材料往返；该 smoke 没有另行安装一个原生 SDK 模块。内核候选安装往返由实际 SDK 集成回归证明，原生/解释器认证 IPC、字面 argv 和停止边界由宿主进程测试证明。构建记录本身不证明独立可重复构建，Web 的源码独立重建另有专门测试。未执行现有数据部署、真实模型验收、真实播放器重试、提交或推送。
