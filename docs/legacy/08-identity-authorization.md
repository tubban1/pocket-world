# 08 匿名身份及渐进授权 v0.3

## 生命周期
PREVIEW：不创建持久角色，只读公开内容/本地虚构预览，必要技术日志最少化。GUEST：用户主动开始/加入共享事件 → persistent guest session +角色（默认7天TTL；明确告知保存期，不等于不保存）。RULE在有效期内；访客可随时删除；长期离线托管/付费须账户。ACCOUNT：OAuth登录后凭独立认领码并验证原访客控制权，事务迁移角色及历史，guest capability失效，跨设备查询本人角色。不允许同一角色有两种 owner。
公开分享凭证（高熵 random ID，event deadline/可撤销）仅允许读取和请求参加；不是所有权。guest capability 256-bit CSPRNG、服务端 hash/HMAC存储，限定角色/权限、短期访问凭证≤30分钟、会话7天、轮换/撤销；查询不得靠 guessable character_id。Web 用 Secure HttpOnly SameSite cookie、CSRF token+Origin校验，OAuth配合 state/PKCE；token 不写URL、日志和分析事件。角色创建、分享、认领都不公开控制密钥。首次 OAuth 仅永久保存、跨设备恢复、AI付费授权或账户管理；不在打开工具即触发。

## v0.3 实现
| 从哪里来 | 凭证 | 说明 |
|---|---|---|
| 网页访客 | `pw_guest` HttpOnly Cookie | 写操作还要求同源 Origin 与 `x-pocket: 1` 请求头；每次回来续 7 天 |
| 网页登录 | `pw_account` HttpOnly Cookie | OIDC 授权码 + PKCE + state + nonce |
| MCP 客户端、MCP App 访客 | `X-Pocket-Guest` 请求头（256 位随机）或用它换来的 30 分钟 `pwg_…` 令牌 | 只放在连接设置或框架内存，任何工具都不接受也不返回它 |
| MCP 客户端登录 | OAuth 2.1，`pwo_…` 令牌 | 本站自带授权服务器：动态注册、PKCE S256、精确 redirect、resource 绑定、刷新轮换、撤销；暂不支持 Client ID Metadata Documents |

登录本身由外部 OIDC 提供方完成（`OIDC_ISSUER` 等），没有配置时登录入口不显示，匿名玩法不受影响。没有安全通道的 Agent 调用创建工具会得到 `unsupported_host` 和网页地址，仍可看镇子、看邀请。

认领有两条路：网页里访客 Cookie 与登录会话同在一个浏览器，直接认领；MCP App 里先用访客秘密换 5 分钟一次性认领码，再由宿主以登录身份调用 `claim_character`。认领后访客凭证立刻失效。

## MCP 宿主适配（真实宿主待部署后验证）
OpenAI 官方当前说明工具 noauth 与 oauth2 可混合声明，OAuth 触发需 tool securitySchemes、protected resource metadata、运行时 challenge；MCP HTTP 授权规范使用资源服务器/授权服务器标准流程。参考：
- https://developers.openai.com/plugins/build/auth
- https://developers.openai.com/plugins/build/chatgpt-ui
- https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
规范支持不等于 Pocket World 已通过实际运行。
方案 A（优先）：注册 guest 创建/操作 noauth 或 optional OAuth；通过真实宿主验证 guest capability 只在 UI 私有工具结果通道进入受控组件内存、UI专用工具参数不向模型或历史暴露。不得仅凭 MCP session ID、用户自报ID、widget state、宿主 metadata 当认证。若组件热重载/切对话后没有安全恢复能力，匿名浏览可继续但要求在 Web 安全会话恢复，或明确重新开始；不可假装登录态保留。
方案 B：支持安全专用凭据注入的外部 MCP 客户端使用 scoped capability（非OAuth）；未验证的 headless宿主仅可匿名 public preview/invitation +打开 Web 加入，不能安全编辑匿名角色。Agent-first 的完整匿名写路径是 P0 发布门槛，未通过必须明确限制，而非将 capability 作为普通模型文本或让模型保存密码。
OAuth：按实际 SDK 规格发布 protected resource metadata 和 authorization server metadata；授权码+PKCE S256，精确 redirect URI，验证 issuer/audience/resource/scopes/expiry/signature、撤销；token不透传给下游。工具 OAuth scope player:read、player:write、player:claim、ai:manage，最小授权，私有对象仍二次 ownership 判断。OAuth完成后不自动付费或切AI。
认领：Web 已登录且持有访客Cookie，或经已证实的私有通道生成一次性认领码(5分钟，hash，绑定角色/会话)；兑换需要 OAuth access token 与未用码，锁guest/character、验证有效性、写owner、撤销所有guest token、消费码；重复同账号同幂等键返回同一结果，其他人失败。认领码不出现在公开链接、不由模型文本传递；跨设备恢复通过 OAuth 查询已认领角色。P0验证取消登录、授权不足、不匹配 audience、token 过期、重放、A/B隔离和删除后凭证失效。

## 数据删除
guest expiry 到期拒绝 mutation、暂停调度，24h内删除私有角色/记忆/会话/未用邀请；共同故事保留最少匿名化结果，将删除角色匿名标记，撤回其公开身份；账号删除同理，必要的支付审计独立按合规策略处理。客户端提供期限、删除/撤回、拒绝分享选项。所有保存/公开范围必须有明确提示。详细探针和真实结果见15。

创建访客前先用私有channel bootstrap nonce或Web安全cookie建立匿名请求作用域；创建幂等键仅在该作用域唯一，禁止凭公开幂等键检索他人回执。认领码从已验证的私有会话流程生成，不通过普通公开读工具返回。探针记录模板：probe_id、host/version、commit、environment、脱敏请求/响应摘要、expected、actual、status、evidence；唯一编号以15为准。
