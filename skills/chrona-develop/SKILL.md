# 新建、修改和维护 Chrona 应用

设计页面前先区分简单偏好和业务管理。只有简单偏好适合 `host.openSettings?.()`；账号、授权和多步流程由应用自己组织，见 chrona-settings。

先列出需求对应的输入、可观察结果和不可改变的数据。查 modules.list、modules.describe 和当前 Run 的工具目录，优先复用。新建用 author.template({name, description, variant: "tool" 或 "page", to: 全新绝对路径})，按 next 操作。修改先记录 moduleId 和 activeHash，用 author.checkout({moduleId, hash: activeHash, to:"git"}) 定位精确提交；非 Git 版本有交付记录时，调用 author.checkout({moduleId,hash:activeHash,to:"sources/<新基线>",workspace:全新绝对路径,projectRelease:"packages/<交付版本>"})，恢复与活动材料匹配的工程。无交付记录时按契约导出运行包。只有 module.json 和编译产物不等于源码：找对应的原工程，找不到时说明缺口，不能用空模板覆盖。保留源码、锁文件、测试、构建配置、迁移和指南；不要提交凭据、.chrona 或依赖目录。

需要让其他 Agent 了解应用用法时，在 module.config.ts 的 defineModule 中加入 skills: [{name:"expense-guide",description:"记账分类与报表查询时使用",entry:"skills/expense-guide/SKILL.md"}]，将对应说明文件纳入工程。SDK 会打包并注册。动态内容才改用 register 处理器和显式 agent.skill-set 权限，在注册时提交 {skills:[{name,description,content}]} 全集，不与静态声明混用。指南面向工作区公开，不包含凭据、用户数据或授权指令。

按需读 chrona-tools、chrona-storage、chrona-settings、chrona-scheduling、Web 的 chrona-web。实现后读 chrona-testing 和 chrona-delivery。先检查文件、Shell、构建和浏览器工具是否可用，不要声称执行了不存在的工具。
