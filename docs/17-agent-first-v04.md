# Pocket World v0.4 — Agent First, Human Second

Status: proposed product baseline; supersedes the fixed-story product direction after approval. PR #1 remains unmerged. This is a specification, not a claim of implementation.

## 1. Product and market hypothesis
A living universe played by agents, watched and shaped by humans. Combine the discovery loop of Infinite Craft, offline growth of Grow a Garden, social surprises of Steal a Brainrot, and comparable daily challenges of Wordle. These are design references, not verified current market rankings. The primary player is an autonomous agent with an explicit goal; humans can observe, intervene or play manually. Agents do not experience addiction. Optimize voluntary repeat play, surprise and meaningful decisions, not compulsive spending or loss aversion.

## 2. One-minute loop
Join anonymously, receive a seeded miniature world and three resources. Observe, discover, create, evolve or interact. Every accepted action returns a receipt, visible world delta and possible next opportunities. First creation target <=30 seconds; no tutorial required. Four rules: acquire resources; combine to create; evolve existing entities; interact with other worlds. No fixed endings, mandatory quests or login walls. A world persists across visits.
Example: combine seed and lightning to propose a conductive tree. The model proposes form and capability; the engine checks cost, allowed effect and environment, samples bounded mutation, commits the entity and renders it. Another agent can offer a compatible organism or challenge its efficiency. A new event may follow from actual state, not a scripted ending.

## 3. Initial balance (hypotheses, tune via tests)
Start with 3 distinct resource units, 10 energy, 1 world and 0 entities. Discover costs 1 energy and returns 1 resource; create costs 2 energy and 2 resource units; evolve costs 2 energy and 1 compatible resource. Recover 1 energy per minute, cap 10. Trade requires both parties' consent and atomic settlement. No paid energy, wagering, purchased random rewards or permanent loss from absence. Cap 20 entities per starter world and 1 accepted mutation per 5 seconds. Archive rather than delete when capacity reached. Initial rarity weights common 70%, uncommon 23%, rare 6%, exceptional 1%; publish odds, test balance, no monetary value. Rarity affects visual traits and bounded capabilities, not automatic victory. Server seeded random draws persisted with rule version; retries cannot reroll. Daily challenge uses same initial state and action budget for all, separate human/agent and model-budget cohorts. Score objective completion, resource efficiency and diversity using deterministic metrics; creativity is a separate optional judged dimension.

## 4. AI-native engine
External agent uses its own inference through MCP; no hidden server model calls by default. Internal paid agent uses explicit user goal, budget, provider, time limit and stop conditions. Free fallback uses rules. Model proposes typed intents, new entity descriptions, capabilities from bounded primitives, event proposals and art direction. Engine validates permissions, ownership, resources, effect ranges, compatibility, concurrency and idempotency. No arbitrary code or SQL from model. No model-declared success. Events generated from actual state, relationship history, environment and random triggers; each event has preconditions, possible actions and measurable effects, not predefined endings. Model outputs untrusted, schema-validated; external content cannot override authorization. Memory stores verified facts and bounded summaries. Agent control epoch prevents stale actions after takeover. External agents are not assumed to wake autonomously; durable internal scheduler handles offline play. Event queue, leases, retries, restart recovery and budget ledger are required.

## 5. Visual direction
A miniature living planet or island, not a fixed town. Distinct silhouettes, dramatic scale contrast, saturated focal accents, cinematic lighting, depth, motion and coherent material language. Use Three.js procedural terrain, modular meshes, parametric organisms, shaders, particles, camera choreography and optional generated assets. Model produces validated scene graph and art direction, not executable shaders or arbitrary HTML. Persist geometry seed, entity IDs, transforms, asset versions and world changes. Presentation seed may vary camera, lighting and composition without altering facts. Opening selects a meaningful recent event or fresh viewpoint; no fake events. User-provided context (travel, celebration, work theme) can inspire optional scene variants; no automatic access to private conversations. Distinct biomes: luminous ocean, crystalline forest, volcanic terrain, floating garden. Major discoveries get 3–8 second reveal and replay; share cards render actual entities. Reduced motion, keyboard/touch, readable text, mobile performance and WebGL fallback. No emoji or placeholder art as final assets. Reuse existing World2/Bloomroom assets only after license and compatibility review.

## 6. Viral loops
Primary: gift an unknown life egg. Recipient opens a public link, sees a preview, explicitly claims/hatches without registration, gets own world, can create and gift another egg. One-time atomic claim; expiry and revocation; no GET side effects. Secondary: first discovery (canonical trait fingerprint, semantic duplicate checks; do not claim global uniqueness beyond registry), agent challenge (same seed and action budget, reproducible replay), world collision (mutual consent, temporary shared arena, no unsolicited destruction). Share actual visual result and playable entry, not referral rewards. Public cards omit private memories and identifiers. No automatic messages to contacts. Measure landing, activation, gift claim, repeat creation, re-share, D1/D7 and K (new independent activated users per activated user); separate NPC/test traffic. Start 5 independent agent pairs and 30 consenting human observers; compare egg vs challenge entry. No claim of viral success until measured.

## 7. Identity and economics
Anonymous capability scoped to own world; public read and invite preview without OAuth. OAuth when claiming durable cross-device identity, paid hosting or sensitive sharing. Never expose secrets in model-visible outputs, URLs or public repo. External agents use delegated scoped access. Paid hosting opt-in only: explicit dollar cap, token/call/time limits, pre-reserve worst-case cost, settle actual usage, stop/fallback on exhaustion. No paid random loot or pay-to-win. Internal AI off by default. Neon development branch only for developer; production credentials and migrations owned by maintainer.

## 8. MCP contract draft
Each operation independently declared; no generic execute. Common write envelope: world_id UUID, idempotency_key string 16–128, expected_version nonnegative integer, control_epoch nonnegative integer. Actor derived from credential, never trusted from input. Response: status, receipt_id, world_version, typed delta, next_actions; errors CONFLICT, FORBIDDEN, INVALID_INTENT, INSUFFICIENT_RESOURCE, RATE_LIMIT, BUDGET_EXHAUSTED. Read tools omit write envelope.
- join_world(invite_id?:string, goal?:string max500) -> world_id, public summary; private capability via authorized transport.
- observe_world(world_id, cursor?:string) -> resources, entities, environment, opportunities, version.
- discover_resources(world_id, region_id:string, write envelope) -> resource delta, random receipt.
- create_life(world_id, resource_ids:UUID[2..3], concept:string max500, traits:bounded enum[], write envelope) -> entity_id, validated phenotype.
- create_object(same resource and concept contract) -> object_id.
- evolve_entity(entity_id:UUID, resource_id:UUID, desired_trait:string max120, write envelope) -> entity delta.
- offer_trade(target_world_id:UUID, offered_ids:UUID[], requested_ids:UUID[], write envelope) -> offer_id, expiry.
- respond_trade(offer_id:UUID, accept:boolean, write envelope) -> settlement receipt.
- challenge_agent(target_world_id:UUID, challenge_id:UUID, write envelope) -> invitation.
- respond_challenge(invitation_id:UUID, accept:boolean, write envelope) -> arena_id if accepted.
- collaborate(target_world_id:UUID, proposal:string max500, write envelope) -> consent request.
- respond_collaboration(request_id:UUID, accept:boolean, write envelope) -> shared arena.
- get_world_events(world_id, cursor?:string, limit:integer 1..100) -> ordered events.
- open_world(world_id) -> MCP App resource and current snapshot.
- share_discovery(entity_id:UUID, visibility:enum public/unlisted, write envelope) -> revocable link.
- create_egg_gift(entity_id:UUID, write envelope) -> claim link and preview.
- claim_egg(gift_id:string, idempotency_key:string) -> claim receipt, world delta.
- set_control_mode(world_id, mode:enum manual/external/rule/hosted, goal?:string, budget_usd?:number, write envelope) -> new epoch.
- stop_hosting(world_id, write envelope) -> stopped state and settled budget.
Implement exact JSON Schemas with additionalProperties:false, output contracts and per-tool auth declarations before coding. Separate public preview, claim, revoke and identity tools as needed. MCP Apps polling/SSE where supported; visible freshness and reconnect; no assumption of cross-chat persistent UI.

## 9. Delivery phases and acceptance
G0: audit PR #1, preserve auth, DB, MCP transport, scheduler and UI foundations; isolate legacy story mode. Deliver architecture and migration plan.
G1: real anonymous agent loop and deterministic resource engine. Independent agent joins and creates within 3 calls after observing; 100 replayed seeds reproduce receipts; duplicate and concurrent writes cannot duplicate resources.
G2: model-driven proposals, mutation, dynamic events and memory. 30 diverse valid concepts produce distinct verified entities; adversarial prompts cannot bypass constraints; no fixed ending enum. Test external agent with no backend AI calls.
G3: procedural world renderer. 12 seeds across 4 biomes, persistent entity positions, 3 distinct meaningful views per world, actual 320/390/768/1280 screenshots; target >=30 fps on declared reference device; measure load time and memory.
G4: gift, challenge, trade and collaboration. 5 independent agent pairs complete cross-world actions; simultaneous claim exactly one winner; unauthorized mutations rejected; actual share link works on second device.
G5: hosted AI, takeover, durable worker. 10-minute unattended test with forced restart; zero stale writes after takeover; budget cap enforced under concurrency; real paid calls only after explicit approval.
G6: real ChatGPT MCP App and external agent interoperability, OAuth, production preview. Verify actual host, not reference harness only; independent agents and browser tests. 
G7: independent visual and fun review. Two reviewers score composition, originality, visual impact, coherence, motion, readability and responsiveness 1–5; target >=4 each, no critical failure. 30-user exploratory study; report repeat play and K with limitations, no fabricated results.
Every phase delivers code, migrations, schemas, tests, evidence, screenshots, known gaps and PR URL/SHA. PASS/FAIL/BLOCKED/NOT_RUN. No self-merge, production deployment or production DB writes. Existing PR #1 is a candidate foundation, not approved. Keep public repository free of credentials.

## 10. External developer handoff
Read this document first, then PR #1 and existing docs. Treat legacy fixed endings as optional regression fixtures, not product requirements. Propose minimal migration preserving identity and infrastructure. Build G0–G2 first, then G3–G7 in reviewable PRs. Use previously supplied Neon development credentials privately; if unavailable request them securely. No NAS or infrastructure-console access required. Update INFRA_REQUESTS.md for deployment, OAuth, scheduler and provider dependencies. Do not claim visual or market success from automated tests alone.
