# 基础设施需求

只写需要什么，不写任何真实值。变量说明见 `.env.example`。状态：待办 = 需要项目管理方操作。

## 上线必需

| # | 环境 | 需要什么 | 用途 | 权限 | 怎么验收 | 状态 |
|---|---|---|---|---|---|---|
| 1 | Vercel Preview、Production | `DATABASE_URL`、`SESSION_SECRET`（每个环境各自生成，≥32 字符）、`APP_BASE_URL`（生产为 `https://pocket.world2.co`；预览可以不填，自动使用 Vercel 给的分支地址，需要开启“自动暴露系统环境变量”） | 应用运行 | 设置环境变量 | `GET /healthz` 返回 `ok: true` | 待办 |
| 2 | Neon production 分支 | 合并前执行一次 `npm run migrate`（`DATABASE_URL_UNPOOLED`、`DB_SCHEMA=pocket`）。v0.4 只新增表，不改动旧数据，旧版本程序仍可运行 | 建表 | 能建 schema 的迁移角色 | 再执行一次显示 `is up to date` | 待办 |
| 3 | 任选其一 | **星球的心跳**，二选一，见下节 | 没人打开网页时，交给规则照看的星球和四颗内置星球继续生活 | 见下节 | 关闭所有页面 10 分钟后，`/healthz` 的 `scheduler_lag_s` 小于 70 | 待办 |
| 4 | OIDC 提供方 | 新建 Web 应用；回调 `https://pocket.world2.co/auth/callback`；scope `openid`；得到 `OIDC_ISSUER`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET` | 长期保存星球、换设备找回、宿主 OAuth 登录 | 提供方控制台 | 网页登录并保存后，另一台设备登录能看到同一颗星球 | 待办 |

没有第 4 项也能上线：登录入口自动隐藏，访客星球在最后一次来访后保留 7 天。

**顺序很重要**：先做 1 和 2，再合并。合并后 Vercel 会用 `npm run build:vercel` 构建并替换现在的页面；变量缺失时首页能打开，但进不了星球。

### 星球的心跳
- **A. 独立调度器（推荐）**：在任何能长期运行 Node 22 的机器上执行 `npm ci && npm run build && npm run worker`，配置 `DATABASE_URL`、`SESSION_SECRET`、`APP_BASE_URL`（与网站相同），进程退出后自动重启。任务约 1 秒内执行，可以同时跑多个。
- **B. 每分钟请求一次**：设置 `CRON_SECRET`，每分钟 `GET https://pocket.world2.co/api/cron/tick`，请求头 `Authorization: Bearer <CRON_SECRET>`。Vercel Cron 会自动带上这个请求头，在 `vercel.json` 加入：
  ```json
  "crons": [{ "path": "/api/cron/tick", "schedule": "* * * * *" }]
  ```
  每分钟一次的 Cron 需要 Vercel 付费套餐，免费套餐会让部署失败，所以没有预先写进仓库。

成本提示：两种方式都会让 Neon 计算节点几乎不休眠。没人看也没人照看的星球 24 小时后会睡着，不再产生任务，回来时按规则一次补齐；但四颗内置星球和调度器的查询仍在。想省钱可以把 B 的频率降到 5 分钟。

### 分享图
分享图由服务端用 CPU 现画，一张约 4–5 秒（开发机），之后按内容缓存。请让 `/card/*` 的响应能被 CDN 缓存（响应头已经写好），函数时限不低于 30 秒、内存不低于 1 GB。

## 上线后验证，需要真实环境

| # | 需要什么 | 用途 | 验收 | 状态 |
|---|---|---|---|---|
| 5 | 一个可以访问的预览地址，和能添加自定义 MCP 应用的 ChatGPT 账号 | 验证真实宿主：框架显示、直接请求是否放行、全屏、登录 | [17 号文档](docs/17-agent-first-v04.md) G6 | BLOCKED |
| 6 | 来自 fork 的 PR 需要在 Vercel 点一次授权才会生成预览 | 得到第 5 项的预览地址 | PR 页面出现可以打开的预览链接 | 待办 |
| 7 | 30 位真实玩家 | 可玩性与再次来玩的意愿 | 17 号文档 G7；用 `npm run growth` 读数据 | NOT_RUN |

## 需要批准

| # | 需要什么 | 用途 | 说明 | 状态 |
|---|---|---|---|---|
| 8 | AI 预算与 `AI_API_KEY`、`AI_MODEL`，再把 `AI_ENABLED` 设为 `true` | 托管模型（`hosted`） | 每颗星球一个美元上限，先预留后结算；超出或失败自动退回免费规则。外部 Agent 和免费规则都不需要它；未批准前保持关闭 | 等待批准 |
| 9 | 生产环境把运行角色与迁移角色分开；运行角色只需要 `pocket` schema 的读写权限 | 最小权限 | 目前开发分支两个地址使用同一角色 | 建议 |
