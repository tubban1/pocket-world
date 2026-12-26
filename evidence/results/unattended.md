# Planets with nobody watching

2026-12-26T15:16:18.605Z to 2026-12-26T15:26:55.382Z (10.6 minutes) on the Neon development branch, in a temporary schema that was removed afterwards. No web server and no client were running, except for a few seconds when half of the owners took their planets back. One standalone worker (`dist/server/worker.mjs`) was killed with SIGKILL after 300.3 s and started again 15 s later. AI was off: these are the free rules, not a model.

| Check | Result |
|---|---|
| Planets under the free rules | 8 guest planets and 4 house planets |
| Guest planets that did nothing | 0 |
| Decisions on guest planets | 43 |
| All decisions, by tool | discover_resources 28, create_life 20, evolve_entity 3 |
| New lives on guest planets | 20 |
| Sky events | met 4, open 9 |
| Lag before the kill | median 1065 ms, P95 2380 ms, 88 jobs, 0 failed |
| First job after the restart | 5.2 s |
| Lag from 20 s after the restart | median 684 ms, P95 2055 ms, 79 jobs, 0 failed |
| Two decisions from one due time | 0 |
| Essences spent without exactly one receiver | 0 of 51 |
| Chronicles with a hole or a repeat | 0 |
| Writes that landed after a takeover | 0 on 4 planets, watched for 200 s |
| Dead jobs | 0 |

Result: **PASS** (needs: every planet active, no repeats, no holes, no stale writes, no dead jobs, P95 under 10 s).
