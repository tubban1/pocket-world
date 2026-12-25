# 灯下镇 · Pocket World（v0.3）

一座放在台灯下的小镇。你在忙，它继续生活：居民散步、聊天、遇到麻烦；你的角色可以听你的，也可以自己过日子。朋友点开一个链接，不用注册，选一次，就改变你们共同故事的结局。

网页、`/mcp`（Agent 可直接玩）和 ChatGPT 等客户端里的 MCP App 是同一个小镇：同一套规则引擎、权限和 PostgreSQL。

![第一次打开灯下镇](evidence/screenshots/01-first-visit-desktop.jpg)

- 目标入口：https://pocket.world2.co ，MCP：https://pocket.world2.co/mcp （**本分支尚未部署到生产**，部署由项目管理方负责，需要的配置见 [INFRA_REQUESTS.md](INFRA_REQUESTS.md)）
- 实际测试结果和截图：[evidence/README.md](evidence/README.md)，逐条区分 PASS / FAIL / BLOCKED / NOT_RUN

## 在本机跑起来

需要 Node.js 22 或更新。不需要任何账号：`npm run dev` 会自带一个真实的本地 PostgreSQL 18、调度器和本地登录服务。

```
npm ci
npm run build
npm run dev
```

打开 http://localhost:5199 。想看多人效果，再用一个无痕窗口打开邀请链接。MCP 地址是 http://localhost:5199/mcp ，参考宿主页是 http://localhost:5199/host.html 。

| 命令 | 作用 |
|---|---|
| `npm run dev:neon` | 同上，但连 `.env.local` 里的 Neon（会先执行迁移） |
| `npm run build` | 字体子集、故事卡素材、网页、MCP App、服务端，输出到 `dist/` |
| `npm run build:vercel` | 在上面的基础上生成 `.vercel/output`（静态白名单 + 一个函数） |
| `npm start` / `npm run worker` | 运行构建后的服务 / 独立调度器（环境变量见 `.env.example`） |
| `npm run migrate` | 用 `DATABASE_URL_UNPOOLED` 执行版本化迁移，可重复运行 |
| `npm test` | 引擎、并发、身份、MCP、世界持续运行、Vercel 产物（本地 PostgreSQL 18） |
| `npm run test:browser` | 真实 Edge：多人邀请、故事卡、登录恢复、托管、断线、布局、MCP App |
| `npm run test:neon` | 核心套件跑在真实 Neon 上，每个文件用一个临时 schema，结束即删 |
| `npx tsx scripts/evidence-pairs.ts` / `evidence-unattended.ts` / `measure.ts` | 重新生成 `evidence/results` 里的五对玩家、无人值守（Neon，10 分钟）和性能记录 |
| `npm run typecheck` / `npm run check` | 类型检查 / 契约与文档一致性检查 |
| `npm run art` | 重新拍摄故事卡背景与缩略图（需要有显卡的浏览器；结果已提交在 `art/`） |

`npm test` 和 `npm run test:browser` 前要先构建；测 Vercel 产物要先跑 `npm run build:vercel`。

## 代码在哪里

| 目录 | 内容 |
|---|---|
| `src/domain` | 纯规则：地图、数值、三个故事、结局、居民与托管的决策。没有时钟和数据库 |
| `src/content` | 中英文故事、对白、结局 |
| `src/app` | 事务、权限、幂等、调度、托管、身份、查询。所有入口都走这里 |
| `src/ai` | 可替换的 AI Provider、预算与降级（默认关闭） |
| `src/server` | HTTP、MCP、OAuth、故事卡绘制、Vercel 入口；`src/worker` 是独立调度器 |
| `src/client` | Three.js 小镇与 Preact 界面；`main.tsx` 是网页，`app-entry.tsx` 是 MCP App |
| `spec/mcp-tools.json` | 33 个工具的契约，服务端注册与校验都直接读它 |
| `db/migrations` | 版本化迁移 |

## 文档

| 文件 | 负责什么 |
|---|---|
| [01 产品](docs/01-product-vision.md) · [02 规则](docs/02-game-design.md) · [03 增长](docs/03-social-growth.md) | 玩法、数值与故事、传播 |
| [04 托管](docs/04-agent-autonomy.md) · [05 世界](docs/05-world-engine.md) · [06 MCP](docs/06-mcp-specification.md) | 控制权、调度与事务、工具契约 |
| [07 界面](docs/07-client-design.md) · [08 身份](docs/08-identity-authorization.md) · [09 数据](docs/09-data-model.md) | 美术与交互、匿名与登录、存储 |
| [10 商业](docs/10-business-model.md) · [11 安全](docs/11-security.md) | 额度与成本、防滥用与隐私 |
| [12 路线](docs/12-implementation-roadmap.md) · [13 验收](docs/13-acceptance-criteria.md) · [15 技术验证](docs/15-technical-validation.md) | 进度、验收状态、实测记录 |

规则以对应文档为准，接口字段以 `spec/mcp-tools.json` 为准。字体为 [LXGW WenKai Lite](https://github.com/lxgw/LxgwWenKai-Lite)（SIL OFL 1.1，子集化后更名为 Underlamp，许可随字体一起发布）；角色、场景、图标和文案均为本项目原创。
