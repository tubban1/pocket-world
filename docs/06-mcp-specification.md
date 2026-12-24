# 06 MCP 工具与接口契约 v0.2

规范草案，尚未注册任何真实工具。唯一端点 /mcp（Streamable HTTP；按 SDK 与宿主协商版本）。独立声明每个操作，禁止万能 execute/interact。工具列表稳定可发现，能力与授权明确；不把 UI 当唯一实现。机器可读定义在 spec/mcp-tools.json：每个工具有 inputSchema、outputSchema、annotations、security（拟映射实际 SDK）、UI resource；落地时生成并对照注册描述符，schema 变更须更新验收。

## 工具分组
- 公开 noauth：open_world（预览/打开 UI，不写状态），get_invitation（公开事件），get_public_story（公开投影）。
- 访客创建：create_guest_character（主动开始共享游戏才持久化）。私有编辑需要访客 capability 或 OAuth：get_character、get_world_snapshot、get_world_updates、move_character、rest_character、cancel_travel、talk_character、gather_resource、craft_item、offer_gift、respond_gift、start_event、join_event、submit_choice、leave_event、create_invitation、revoke_invitation、set_control_mode、create_story_share、revoke_story_share、delete_guest_character。其中 noauth 表示不要求 OAuth，不代表无需对象授权。
- OAuth 专用：claim_character（验证独立短期认领码+账号），list_my_characters（跨设备），set_ai_budget（明确付费上限），delete_character（永久账号角色删除）。AI 模式切换还须 OAuth + 已授权额度；RULE/MANUAL 不需 OAuth。可选 OAuth 工具以双方 security scheme 声明，服务端按实际凭证和对象验证。
- UI 专用的短期 guest capability 仅经宿主私有通道保存/传递；禁止在 structuredContent、content 文本、URL、分享卡、可模型读取的上下文输出；真实宿主验证见08。若安全传递不可用，headless Agent 可 noauth 预览、查看公开邀请并引导 Web 匿名加入；支持安全 credential injection 的 MCP 客户端可完整匿名操作。不得为兼容性降级成只凭角色ID即可写入。

## 契约约定
ID UUID；公开分享 ID 为不可猜测随机串（独立于角色ID）；version/control_epoch/cursor为非负安全整数；时间 ISO 8601 UTC。每个业务请求返回结构化 {status:"ok",data:{...}} 或 {status:"error",error:{code,message,retryable,latest_version?}}。Schema 中 data 按工具分别限定，错误统一。MCP 错误使用 isError true 及安全内容；协议错误按 JSON-RPC；OAuth challenge 按官方文档返回相应 HTTP 或工具错误元数据，不用业务错误代替授权。不要重试缺少权限；冲突读取最新后重新由用户决定，不自动覆盖；同幂等键不同payload返回 idempotency_conflict。status=ok 不等于动作已完成，异步返回 action_state 与 receipt_id，之后通过 updates 查询。所有工具只回传授权视图。
Annotations：readOnlyHint 对只读为true；写操作 false；destructiveHint 对删除/撤销/资源转移为true；idempotentHint 仅有幂等键强制且实现验证后使用true；openWorldHint true（多人环境），不把 hint 当权限。
UI：关联 _meta.ui.resourceUri="ui://pocket-world/town.html"；资源使用 MCP Apps 标准 MIME/桥接（按实际 SDK），UI tool result 与普通 tool result 同业务数据；UI 专属秘密走验证过的不可见通道。tool output不允许嵌任意用户 HTML。宿主可用性和自动轮询不可预设。
## 示例
A create_guest_character→start_event(moon_lantern)→submit_choice(woods)→create_invitation→B get_invitation→create_guest_character→join_event→submit_choice(verify)→A get_world_updates 得到 FOUND。A/B 的选择和 receipt 独立；共享 outcome 一致。过期、重复、版本冲突、权限错误均是预期路径。具体 schema 当前仅候选，P0 校验宿主兼容性、P1 用契约测试确认 server 实际声明与 JSON 一致。
## Web 对应
公开 GET /i/{public_id}、/s/{public_id} 只读（无占槽/会话侧效）；Web 游戏操作通过相同 Application 命令接口（同 schema/授权/幂等），不复制规则。MCP tool 是 Agent 验收入口，不以 Web API 成功替代独立 Agent 对真实 MCP 调用。

## 字段映射与契约检查
E01/E02/E03 对应 moon_lantern/treehouse/mystery_parcel；rest→rest_character，gather→gather_resource，craft→craft_item，talk→talk_character，gift→offer_gift/respond_gift，单人结束 submit_choice(solo_finish=true)。事件写入使用 expected_event_version，读取以 character_id 确定授权世界；open_world 为公开预览。直接运行 node scripts/check-design.mjs 做结构检查；不等于真实 SDK/JSON Schema 实例兼容测试。工具协议结果中的 UI 私有 metadata 与 guest capability 只在验证后启用。
