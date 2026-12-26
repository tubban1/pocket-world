# 15 技术验证与阻塞项 v0.3

## v0.3 实现后的结论（2026-12-25，本地与 Neon development，未部署）
T01–T12 的当前结论和证据见 [evidence](../evidence/README.md)。下面是影响设计的实测发现：

| 问题 | 实测 | 因此 |
|---|---|---|
| Neon 往返 | 从开发机到数据库约 175 ms | 一次命令尽量合并成少量往返；并发靠行锁和版本号，不靠进程内状态 |
| MCP 匿名身份 | MCP 会话不能当用户身份，模型也不该拿到密钥 | 界面自己生成访客密钥，只放在框架内存里，用请求头直接发给本站；没有私密通道的客户端只能看，并得到网页入口 |
| 框架内请求 | 沙箱框架没有来源（origin 为 null），字体与图片也受跨域限制 | 静态素材开放跨域读取；直接请求被拦时退回宿主工具调用，只读 |
| 首屏 | 3D 小镇要几秒才能搭好 | 先显示文字和选择，场景分段搭建后淡入，见 [性能记录](../evidence/results/performance.md) |
| 调度 | 独立进程用租约领取任务，被强杀后由下一个进程接手 | 见 [无人值守记录](../evidence/results/unattended-neon.md) |
| Vercel | Build Output 产物按平台路由规则在本机跑通 | 平台上的冷启动、回包后继续执行、定时触发仍未验证，状态 BLOCKED |

以下是 v0.2 设计阶段的历史记录，保留作对照，其中的“未实现”“未跑”已被上面的结论取代。

## 2026-12-25 实际证据（Windows OWL LAB）
基线 Git main acfb0ca5c77e3834b2b68f077e5191d7440164f4；NAS与origin一致、工作区干净，前一版仅 index.html + README/docs。对正式域名发出 HTTPS GET：
| 项 | 实测 | 结论 |
|---|---|---|
| / | HTTP 200 | TLS/首页 PASS |
| /mcp | HTTP 404 | 未实现，MCP实际验收 BLOCKED |
| /.well-known/oauth-protected-resource | HTTP 404 | 尚无OAuth元数据，授权测试 BLOCKED |
| /docs/01-product-vision.md | HTTP 200 | FAIL：仓库文档在静态部署可访问 |
| 修复后首页 | HTTP 200 | PASS |
| 修复后 /docs/01-product-vision.md 与 /README.md | HTTP 404 / 404 | PASS：正式域名隔离复测 |
| 修复后 /spec/mcp-tools.json（新版提交前） | HTTP 404 | 路径未公开，提交后仍需复测 |
| 旧 deployment 直接 URL /docs/01-product-vision.md | HTTP 302 | 重定向；未验证最终目的页，不能声称全部旧部署不可访问 |
隔离修复 commit cba8b973548bc918c8259a90b88e934ad7744f33：index.html迁至 public/，配置 outputDirectory=public，只发布前端公共文件。旧公开副本和缓存可能仍存在；后续验证历史 deployment 访问保护，不在公共首页放内部信息。
之前经 Neon 实际 SQL SELECT current_database(), current_user, server_version 验证 pocket_world、pocket_world_owner、18.7。独立项目已创建；没有迁移、表结构、Vercel数据库连接或运行时。

## 官方规范核查（2026-12-25）
- OpenAI MCP server/UI quickstart: https://developers.openai.com/plugins/build/app-quickstart — MCP工具与可选 iframe 组件，标准桥接。
- OpenAI UI: https://developers.openai.com/plugins/build/chatgpt-ui — 工具关联资源、宿主桥接、可选扩展需能力检测。
- OpenAI auth: https://developers.openai.com/plugins/build/auth — tool-level noauth/oauth2 与可选认证，protected resource元数据和 challenge 组合；对象安全自行实施。
- MCP HTTP authorization: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization — HTTP授权流程与资源验证；实现时固定宿主共同支持的协议版本。
- Vercel build output: https://vercel.com/docs/builds/configure-a-build — 仅公开构建输出目录，已按此修复正式域名。
以上确认接口设计有官方依据，不是本项目已成功使用。不能把 MCP session id 当用户身份，也不能承诺宿主长驻、周期调用或私有 guest credential 稳定可用。

## P0 实验矩阵（最小隔离探针，全部未跑）
| ID | 真实实验/证据 | 判定 |
|---|---|---|
| T01 | test branch/preview 部署 SDK /mcp，独立Agent initialize、tools/list、noauth echo/read | 无OAuth、正确结构化响应；未实现/BLOCKED |
| T02 | 真ChatGPT Web新对话调用 open_world，关联UI资源、初始化与 tool-result | iframe可渲染、响应匹配；BLOCKED |
| T03 | 访客创建、写回真实服务；双独立浏览器/Agent会话隔离 | 初次无登录；私有token仅安全通道，A能写A/B不能写A；BLOCKED |
| T04 | 检查模型可见上下文、用户聊天转录、UI bridge、刷新/切对话、URL与服务日志（用合成探针秘密） | guest token/claim code不泄露；安全通道证明不足即禁用相应宿主写入；BLOCKED |
| T05 | tool级 noauth/optional/OAuth metadata +正式protected resource challenge，授权码+PKCE | noauth不弹授权，保存工具才触发；BLOCKED |
| T06 | 取消OAuth后继续匿名、OAuth无效token/issuer/audience/scope、过期、撤销 | 失败清晰且无副作用；BLOCKED |
| T07 | OAuth认领：独立访客控制码+登录 user，A/B竞争、重放、旧token | 仅合法所有者成功，跨设备恢复；BLOCKED |
| T08 | MCP Apps 可见状态定时拉变化（5/15/30s）及手动刷新，记录允许频率、延迟、消耗、隐藏/重启 | 无重复事件，明确失效/退避，不声称常驻；BLOCKED |
| T09 | Web无OAuth cookie+CSRF，跨域/第三方iframe、受邀者另设备直接进入 | 访客流程真实可玩，无公开凭证；BLOCKED |
| T10 | Neon test branch建最小表、并发占槽、幂等与权限、部署端数据库查询 | 实际连接/并发回执；NOT_RUN |
| T11 | worker调度精度/租约/重启，10分钟关页面继续模拟；记录费用 | 真实服务器继续执行、无重复；NOT_RUN |
| T12 | production静态隔离、TLS、git同步、历史部署访问策略 | 正式域名部分PASS，历史/新版spec复测待办。 |

证据每项记录时间、commit、URL、客户端、实际工具结果、延迟、脱敏日志和截图；失败分支给出真实状态。必须由真实 Agent 完成 T01/T03/T05/T07（不是内部 API），Web/MCP Apps另验。实现 P0探针需单独工程提交；本次是文档优化与已有线上探测，不虚构 MCP/OAuth成功，不购API，不创建业务表。


## 追加实测
生产 /docs/01-product-vision.md GET 返回404，静态文档泄露修复复测通过。GitHub仓库已公开，公开源码与生产静态目录隔离是预期。/mcp GET仍为404（服务尚未实现）。Schema JSON可解析不代表MCP SDK兼容。

## 设计结构复核
真实 Windows NAS 执行 node scripts/check-design.mjs：PASS（29个工具名称唯一、根schema为object、授权声明、写入幂等字段、工具与文档覆盖、发布目录隔离）。此为静态结构测试，未运行真实MCP注册、JSON Schema实例测试或OAuth。当前GitHub实际可见性Public；生产域名的静态文件访问隔离不等于仓库私有，后续证据必须脱敏。
