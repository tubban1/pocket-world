# 匿名与授权 v0.2
访客无需OAuth；预览不写数据库，首次有效动作创建随机访客ID与256位随机能力凭证，数据库仅保存哈希，7天绝对期限。Web 使用 Secure HttpOnly SameSite cookie，写入检查Origin/CSRF。公开邀请ID仅允许查看及申请加入，不能控制角色。匿名会话仅控制自身角色；不以IP、MCP session ID或模型自报身份授权。
MCP 匿名方案A：宿主UI安全保存短期能力凭证并通过受控工具调用传递；不得进入模型可见文本、日志或分享链接。若宿主不能保证隔离，方案B：匿名只读/无持久化演示，持久化写入通过Web入口；必须明确限制，不能冒充完整匿名MCP体验。
OAuth时机：永久保存、跨设备、付费AI。采用授权码+PKCE S256，验证issuer/audience/expiry/scope，资源元数据与授权服务器发现按实际MCP规范实现。scope game:read game:write game:claim ai:manage；账户认领同时验证访客控制权及账户授权，事务内转移并撤销旧凭证。禁止隐式合并。
技术探针：匿名initialize/list/call；两个隔离访客越权拒绝；UI凭证是否进入模型上下文；混合公开与受保护工具是否触发正确OAuth；PKCE、过期、错误audience、撤销、并发认领；跨设备恢复。记录真实请求/脱敏回执与宿主版本。当前未实现，详见15。
