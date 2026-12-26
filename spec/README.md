# 接口契约

`mcp-tools.json` v0.4.0，29 个独立工具，全部已实现。它由 `src/contracts/spec.ts` 生成（`npm run contract`），服务端注册工具、校验输入输出、网页接口 `/api/tools/:name` 用的是同一份定义；测试会比对两者是否一致。

工具按用途的清单和写入规则见 [docs/18](../docs/18-v04-architecture.md) 第 4 节。`legacy/` 是 v0.3 的契约，只供回归用例参考。
