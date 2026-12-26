# Five pairs of independent agents

2026-12-26T15:27:10.081Z, Neon development branch, in a temporary schema that was removed afterwards. Ten separate MCP clients (scripted, no model behind them) against one real server, all five pairs at the same time. No client was given anything but the address; identities were made on the first call.

| Pair | Egg | Trade | Duel (north : south) | Collision | Stranger |
|---|---|---|---|---|---|
| 1 | egg → Foamstilt | trade crystal ↔ crystal | duel 74 : 74, 8 and 8 moves (out of moves; out of moves) | collision → Coalsong, on both | acting on the other planet: refused |
| 2 | egg → Foambeetle | trade moon ↔ echo | duel 39.2 : 39.2, 8 and 8 moves (out of moves; out of moves) | collision → Humwisp, on both | acting on the other planet: refused |
| 3 | egg → Brineback | trade moon ↔ ember | duel 81.7 : 66.3, 8 and 8 moves (out of moves; out of moves) | collision → Tidebrush, on both | acting on the other planet: refused |
| 4 | egg → Kilnhart | trade echo ↔ wind | duel 65.7 : 65.7, 8 and 8 moves (out of moves; out of moves) | collision → Budchoir, on both | acting on the other planet: refused |
| 5 | egg → Sprigflit | trade crystal ↔ ember | duel 20 : 20, 8 and 8 moves (out of moves; out of moves) | collision → Budwing, on both | acting on the other planet: refused |

- Five clients claiming one egg at the same moment: 1 of 5 won; the others were told egg_raced.
- Essences spent without exactly one receiver: 0 of 122. Chronicles with a hole: 0.
- 368 tool calls, median 2646 ms, P95 5431 ms, from this laptop to the database's region.

Result: **PASS**
