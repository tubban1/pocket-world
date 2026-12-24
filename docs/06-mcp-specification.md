# MCP 契约 v0.2
统一 /mcp，Streamable HTTP；initialize、tools/list、tools/call、resources/read 按协商版本实现。每个业务动作独立声明，禁止万能执行器。spec/mcp-tools.json 为输入契约，所有对象拒绝额外字段。公共工具不要求 OAuth；匿名写入使用服务端验证的访客能力凭证，不使用 MCP session ID 作为身份。账户工具要求 OAuth，按08验证宿主能力。
返回统一结构化结果 {status, data, error, request_id}；成功 data 包含实际实体版本和游标（适用时），失败 error 包含 code、message、retryable。协议错误与业务错误分开，业务失败 isError=true。错误码 unauthorized, forbidden, conflict, invalid_action, expired, full, rate_limited, budget_exhausted, cursor_expired。写入幂等键与 expected_version/control_epoch 见05。
UI 资源 ui://pocket-world/main.html；工具关联 _meta.ui.resourceUri，资源 MIME text/html;profile=mcp-app。宿主桥接初始化后才发工具调用；不依赖 iframe cookie、任意外部网络或跨对话常驻。UI-only 能力凭证传输必须实测；不能安全传递则匿名写入转 Web，不能降低授权。
测试：工具逐个 schema 正反例、真实独立 Agent 完成匿名体验与邀请、真实 ChatGPT 渲染及工具调用；未通过不发布插件。
