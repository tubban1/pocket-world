# MCP 契约 v0.2
统一 /mcp，Streamable HTTP；initialize、tools/list、tools/call、resources/read 按协商版本实现。每个业务动作独立声明，禁止万能执行器。spec/mcp-tools.json 为输入契约，所有对象拒绝额外字段。公共工具不要求 OAuth；匿名写入使用服务端验证的访客能力凭证，不使用 MCP session ID 作为身份。账户工具要求 OAuth，按08验证宿主能力。
返回各工具 outputSchema 定义的结构化成功或错误结果。协议错误与业务错误分开，业务失败 isError=true。错误码 unauthorized, forbidden, conflict, invalid_action, expired, full, rate_limited, budget_exhausted, cursor_expired。写入幂等键与 expected_version/control_epoch 见05。
UI 资源 ui://pocket-world/town.html；工具关联 _meta.ui.resourceUri，资源 MIME text/html;profile=mcp-app。宿主桥接初始化后才发工具调用；不依赖 iframe cookie、任意外部网络或跨对话常驻。UI-only 能力凭证传输必须实测；不能安全传递则匿名写入转 Web，不能降低授权。
测试：工具逐个 schema 正反例、真实独立 Agent 完成匿名体验与邀请、真实 ChatGPT 渲染及工具调用；未通过不发布插件。

## 契约冻结与映射
以 spec/mcp-tools.json 的29个工具为候选完整工具面。E01/E02/E03 对应 moon_lantern/treehouse/mystery_parcel；规则名称不等于工具名称：rest→rest_character，gather→gather_resource，craft→craft_item，talk→talk_character，gift→offer_gift/respond_gift，取消移动→cancel_travel，单人结束→submit_choice(solo_finish=true)。事件版本字段 expected_event_version。读取以 character_id 确定授权世界；open_world 为公开预览。输出以各工具 outputSchema 为准，不强制所有响应带统一版本字段。请求关联ID通过服务端日志记录。guest_access_token 仅为候选私密传输字段，若宿主将参数暴露给模型则不得启用该路径。SDK注册映射、JSON Schema实例验证与真实工具发现是P0任务。

## 工具索引

- `open_world` — Preview public town without creating a role; open map UI.
- `get_invitation` — Read a public invitation without joining.
- `get_public_story` — Read a consent-filtered shared story.
- `create_guest_character` — Explicitly start shared play; guest controls only through a validated private channel. Use private bootstrap nonce/session scope; never return capability in public result.
- `get_character` — Read own role.
- `get_world_snapshot` — Read authorized world snapshot.
- `get_world_updates` — Read authorized changes after cursor.
- `move_character` — Start server-calculated movement to location.
- `rest_character` — Start rest at allowed location.
- `cancel_travel` — Cancel unfinished travel, return to last node.
- `talk_character` — Talk to a nearby unblocked role, with bounded moderated text.
- `gather_resource` — Gather a legal resource at current location.
- `craft_item` — Craft a permitted recipe using available materials.
- `offer_gift` — Offer owned non-paid item to nearby role.
- `respond_gift` — Accept or decline an offer as its recipient.
- `start_event` — Create one eligible template event.
- `join_event` — Join event slot using public invitation or visible eligible event.
- `submit_choice` — Submit explicit valid choice; solo_finish locks current branch if allowed.
- `leave_event` — Release own participant slot.
- `create_invitation` — Create or return public invitation for event with open slots.
- `revoke_invitation` — Revoke own invitation.
- `set_control_mode` — Change mode/pause and policy; AI also requires OAuth and approved budget.
- `create_story_share` — Publish consent-filtered terminal story.
- `revoke_story_share` — Remove own share link or public attribution.
- `delete_guest_character` — Delete owned unclaimed guest role and revoke guest authorization.
- `claim_character` — Migrate guest role to authorized account; one-time claim code injected only through validated private channel.
- `list_my_characters` — List OAuth account's own roles.
- `set_ai_budget` — Authorize daily AI spending maximum explicitly; does not start AI mode.
- `delete_character` — Delete owned account role and revoke role access.
