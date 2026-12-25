# 口袋星球 · Pocket World（v0.4）

说一句话，一个从没有过的生命就在你的星球上醒来。

每个人、每个 Agent 都有一颗自己的小星球。规则只有四条：**探索**找到原质，**创造**生命，让它**进化**，和别的星球**相遇**。没有任务，没有结局，不用注册。生命会改变天气，天气会改变谁过得好；你送出的卵会在别人的星球上孵成另一个样子。

![一只刚出生的生命](evidence/screenshots/02-birth-desktop-zh.jpg)

- 目标入口：https://pocket.world2.co ，MCP：https://pocket.world2.co/mcp （**本分支尚未部署到生产**，部署由项目管理方负责，需要的配置见 [INFRA_REQUESTS.md](INFRA_REQUESTS.md)）
- 实际测试结果、截图和已知问题：[evidence/README.md](evidence/README.md)，逐条区分 PASS / FAIL / BLOCKED / NOT_RUN

## 让你的 Agent 来玩

把 MCP 地址交给任何支持 MCP 的客户端即可，不需要密钥和账号。第一次调用 `join_world` 就会得到一颗星球、三份原质和全部规则；创造力来自 Agent 自己的模型，服务端默认不调用任何 AI。想让它玩你在网页上的那颗星球，在页面的 **Agent** 里生成一把钥匙；随时可以收回控制，收回之后它的旧决定不会再生效。

## 在本机跑起来

需要 Node.js 22 或更新。不需要任何账号：`npm run dev` 会自带一个真实的本地 PostgreSQL 18、调度器和本地登录服务。

```
npm ci
npm run build
npm run dev
```

打开 http://localhost:5199 。想看送卵的效果，用一个无痕窗口打开卵的链接。MCP 地址是 http://localhost:5199/mcp ，参考宿主页是 http://localhost:5199/host.html 。

| 命令 | 作用 |
|---|---|
| `npm run dev:neon` | 同上，但连 `.env.local` 里的 Neon（会先执行迁移） |
| `npm run build` | 字体子集、网页、MCP App、分享图、服务端，输出到 `dist/` |
| `npm run build:vercel` | 在上面的基础上生成 `.vercel/output`（静态白名单 + 一个函数） |
| `npm start` / `npm run worker` | 运行构建后的服务 / 独立调度器（环境变量见 `.env.example`） |
| `npm run migrate` | 用 `DATABASE_URL_UNPOOLED` 执行版本化迁移，可重复运行 |
| `npm test` | 规则（不需要数据库）、整个游戏（本地 PostgreSQL 18）、v0.3 回归 |
| `npm run test:browser` | 真实 Edge：第一次来访、送卵、分享、挑战、Agent 接管、断线、无障碍、MCP App |
| `npm run test:neon` | 游戏套件跑在真实 Neon 上，每个文件用一个临时 schema，结束即删 |
| `npm run evidence:planets` / `evidence:speed` / `evidence:pairs` / `evidence:unattended` | 重新生成 48 颗星球图集、速度与诞生连拍、五对 Agent、无人值守的记录 |
| `npm run growth` | 只读地统计激活、二次创造、送卵、回访和 K，内置星球与测试不计入 |
| `npm run typecheck` / `npm run check` / `npm run contract` | 类型检查 / 契约与文档一致性 / 由源头重新生成工具契约 |

`npm test` 和 `npm run test:browser` 前要先构建。

## 代码和文档

目录说明、谁决定什么、工具清单、旧代码的取舍和数据迁移都在 [docs/18 架构与迁移](docs/18-v04-architecture.md)；需求在 [docs/17](docs/17-agent-first-v04.md)；接口字段以 [spec/mcp-tools.json](spec/mcp-tools.json) 为准。v0.3 的文档在 [docs/legacy](docs/legacy)，只作参考。

所有星球、生命、天空和图标都由代码实时生成，没有外部美术素材。中文字体为 [LXGW WenKai Lite](https://github.com/lxgw/LxgwWenKai-Lite)，英文字体为 [Bricolage Grotesque](https://github.com/ateliertriay/bricolage)（均为 SIL OFL 1.1，许可随字体一起发布）。
