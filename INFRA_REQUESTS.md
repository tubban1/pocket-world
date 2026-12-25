# 基础设施需求

只写需要什么，不写任何真实值。变量说明见 `.env.example`。状态：待办 = 需要项目管理方操作。

## 上线必需

| # | 环境 | 需要什么 | 用途 | 权限 | 怎么验收 | 状态 |
|---|---|---|---|---|---|---|
| 1 | Vercel Preview、Production | `DATABASE_URL`、`SESSION_SECRET`（每个环境各自生成，≥32 字符）、`APP_BASE_URL`（生产为 `https://pocket.world2.co`；预览可以不填，自动使用 Vercel 给的分支地址，需要开启“自动暴露系统环境变量”） | 应用运行 | 设置环境变量 | `GET /healthz` 返回 `ok: true` | 待办 |
| 2 | Neon production 分支 | 合并前执行一次 `npm run migrate`（`DATABASE_URL_UNPOOLED`、`DB_SCHEMA=pocket`） | 建表 | 能建 schema 的迁移角色 | 再执行一次显示 `is up to date` | 待办 |
| 3 | 任选其一 | **小镇的心跳**，二选一，见下节 | 没人打开网页时小镇继续运行 | 见下节 | 关闭所有页面 10 分钟后，`/healthz` 的 `scheduler_lag_s` 小于 70，居民位置有变化 | 待办 |
| 4 | OIDC 提供方 | 新建 Web 应用；回调 `https://pocket.world2.co/auth/callback`；scope `openid`；得到 `OIDC_ISSUER`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET` | 保存角色、换设备找回、宿主 OAuth 登录 | 提供方控制台 | 网页“登录并保存”后，另一台设备登录能看到同一角色 | 待办 |

没有第 4 项也能上线：登录入口自动隐藏，访客角色保留 7 天。

**顺序很重要**：先做 1 和 2，再合并。合并后 Vercel 会用 `npm run build:vercel` 构建并替换现在的“开发中”页面；变量缺失时首页能打开，但进不了小镇。

### 小镇的心跳
- **A. 独立调度器（推荐）**：在任何能长期运行 Node 22 的机器上执行 `npm ci && npm run build && npm run worker`，配置 `DATABASE_URL`、`SESSION_SECRET`、`APP_BASE_URL`（与网站相同），进程退出后自动重启。任务约 1 秒内执行。
- **B. 每分钟请求一次**：设置 `CRON_SECRET`，每分钟 `GET https://pocket.world2.co/api/cron/tick`，请求头 `Authorization: Bearer <CRON_SECRET>`。Vercel Cron 会自动带上这个请求头，在 `vercel.json` 加入：
  ```json
  "crons": [{ "path": "/api/cron/tick", "schedule": "* * * * *" }]
  ```
  每分钟一次的 Cron 需要 Vercel 付费套餐，免费套餐会让部署失败，所以没有预先写进仓库。

成本提示：两种方式都会让 Neon 计算节点几乎不休眠。没有玩家也没有托管角色时，房间会睡着，但调度器仍会查询。若希望省钱，可以把 B 的频率降到 5 分钟，代价是没人在线时小镇走得慢一些。

## 上线后验证，需要真实环境

| # | 需要什么 | 用途 | 验收 | 状态 |
|---|---|---|---|---|
| 5 | 一个可以访问的预览地址，和能添加自定义 MCP 应用的 ChatGPT 账号 | 验证真实宿主：框架显示、直接请求是否放行、轮询频率、登录 | 13 号文档 A10、A11、A13 | BLOCKED |
| 6 | Vercel 项目里旧部署的访问保护 | 早期部署曾公开过仓库文档 | 旧部署直接地址不能读到 `/docs/` | 待办 |

## 需要批准

| # | 需要什么 | 用途 | 说明 | 状态 |
|---|---|---|---|---|
| 7 | AI 预算与 `AI_API_KEY`、`AI_MODEL`，再把 `AI_ENABLED` 设为 `true` | “更会思考的托管” | 每个账号有每日上限，超出或连续失败自动退回规则托管；未批准前保持关闭 | 等待批准 |
| 8 | 生产环境把运行角色与迁移角色分开；运行角色只需要 `pocket` schema 的读写权限 | 最小权限 | 目前开发分支两个地址使用同一角色 | 建议 |
