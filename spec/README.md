# Pocket World 接口契约
mcp-tools.json v0.2.0-draft，29个独立工具；各 inputSchema/outputSchema 自包含，便于注册或契约校验。它是设计清单，不是现有服务的 tools/list。实际 SDK 需按宿主支持映射 securitySchemes、UI metadata，并确认 outputSchema 及错误封装；fields guest_access_token / claim_code 仅在已证实的私有通道可用，禁止普通模型转交。
游戏规则见 ../docs/02-game-design.md，身份见08，工具见06，验收见13。首版注册时每个已实现 tool 单独声明；未实现不注册假成功工具。
设计检查（无需安装依赖）：node scripts/check-design.mjs 。仅验证 JSON 结构、命名、权限声明、基本字段和文档覆盖，不替代 JSON Schema validator、SDK运行或实际Agent测试。
