# Pocket World — 产品与工程规范 v0.2

状态：设计基线（未实现）。正式入口 https://pocket.world2.co；目标 MCP https://pocket.world2.co/mcp。
公开仓库 tubban1/pocket-world；唯一工作区 Z:\projects\pocket-world。独立 Neon 项目 bitter-darkness-86996950 / pocket_world。现有线上仅开发中静态页。

## 核心体验
一座会在你工作时继续生活的小镇。你的角色会遇到有趣的麻烦，你可以接管，也可让它按规则或付费 AI 自主生活。朋友打开故事邀请，30 秒内做出会改变结局的选择；共同故事成为下一次传播的起点。不是养成签到、游戏挂机收益或 AI 聊天室。

## 阅读顺序与规范归属
| 文件 | 唯一规范责任 |
|---|---|
| [01 产品](docs/01-product-vision.md) | 核心玩法与目标 |
| [02 规则](docs/02-game-design.md) | 动作、资源、事件、NPC |
| [03 增长](docs/03-social-growth.md) | 传播、实验 |
| [04 托管](docs/04-agent-autonomy.md) | 模式、认知、控制权 |
| [05 世界](docs/05-world-engine.md) | 时间、事务、实时协议 |
| [06 MCP](docs/06-mcp-specification.md) | 工具与契约 |
| [07 UI](docs/07-client-design.md) | 美术、交互与宿主 |
| [08 身份](docs/08-identity-authorization.md) | 匿名、OAuth、探针 |
| [09 数据](docs/09-data-model.md) | 存储与约束 |
| [10 商业](docs/10-business-model.md) | 额度、成本 |
| [11 安全](docs/11-security.md) | 防滥用、隐私 |
| [12 路线](docs/12-implementation-roadmap.md) | 任务、依赖 |
| [13 验收](docs/13-acceptance-criteria.md) | 证据与门槛 |
| [14 复用](docs/14-reuse-assessment.md) | 复用评估 |
| [接口契约](spec/mcp-tools.json) | 机器可读的候选工具 Schema |
| [技术验证](docs/15-technical-validation.md) | 已测事实与待测矩阵 |

规则冲突以对应规范归属文件为准，接口字段以 JSON 为准，变更必须同步相关文档和验收编号。P0/P1 未验收前不公开插件，不接支付，不启动常驻模型调用。

