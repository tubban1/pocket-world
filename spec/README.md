# Pocket World 接口契约
`mcp-tools.json` v0.3.0，33 个独立工具，已实现。服务端注册工具、校验输入输出、网页接口 `/api/tools/:name` 都直接读取这份文件，所以它就是现行契约。

改动方式：编辑这份 JSON（`scripts/evolve-contract.mjs` 记录了从 v0.2 到 v0.3 的改动），再运行 `npm run check` 与 `npm test`。
`guest_access_token`、`claim_code` 不会出现在任何工具的输出 schema 中；`claim_character` 的 `claim_code` 只由本站界面填写。
规则见 ../docs/02-game-design.md，身份见 08，工具说明见 06，验收见 13。
