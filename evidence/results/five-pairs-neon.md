# 五对独立玩家，真实 Neon，经 /mcp

时间 2026-12-25T05:37:34.403Z；数据库 Neon development 分支，临时 schema，跑完已删除。每行是两个独立的 MCP 客户端、两个独立身份。1/2 与 3/4 中发起者的选择完全相同，只有朋友的选择不同。这是自动化玩家，不是真实好友试玩（A15 仍为 NOT_RUN）。

| # | 故事 | 发起者选 | 朋友选 | 朋友看到 | 发起者随后读到 | 结果 |
|---|---|---|---|---|---|---|
| 1 | moon_lantern | woods | verify | FOUND | FOUND (7259 ms) | PASS |
| 2 | moon_lantern | woods | backup | CANDLE_FEST | CANDLE_FEST (8256 ms) | PASS |
| 3 | mystery_parcel | square | open_clue | DELIVERED | DELIVERED (7613 ms) | PASS |
| 4 | mystery_parcel | square | ask_postman | RETURNED_SAFE | RETURNED_SAFE (6952 ms) | PASS |
| 5 | treehouse | canopy | wood | TREEHOUSE | TREEHOUSE (7189 ms) | PASS |

数据库核对：已结算故事 5 个，玩家 10 位。
