# 09 数据模型与迁移 v0.3

数据库 Neon 项目 bitter-darkness-86996950，pocket_world PostgreSQL 18。表都建在独立 schema（`DB_SCHEMA`，默认 `pocket`），不使用 `public`。运行用 `DATABASE_URL`，迁移用 `DATABASE_URL_UNPOOLED`；目前两者是同一个开发角色，生产建议分开（见 INFRA_REQUESTS）。所有 SQL 版本化迁移，先 test branch 验证，不在 production 直接试错。
## 实体（标识UUID，时间 timestamptz，版本 bigint 限制在 JS 安全整数内）
| 表 | 核心字段/约束 |
|---|---|
| accounts | id, issuer, subject, created_at；unique(issuer,subject) |
| guest_sessions | id, secret_hash unique, expires_at, revoked_at, created_at |
| guest_access | id, guest_id FK, token_hash unique, scopes, expires_at, revoked_at |
| characters | id, account_id FK nullable, guest_id FK nullable, world_id FK, kind PLAYER/NPC, nickname, appearance_id, traits, location_id, travel JSONB, energy, mode, paused, policy JSONB, version, control_epoch；PLAYER仅一个owner；NPC均空；energy 0–100 |
| worlds | id, template_version, seq, max_players, created_at |
| world_events | id, world_id FK, template_id/version, state, seed, deadline, round, version, outcome_code, resolved_at；状态枚举/终态一致 |
| participants | event_id FK, character_id FK, slot_id, status, choice_id, chosen_at；unique(event_id,character_id); unique活跃(event_id,slot_id); 每角色至多1个活跃参与（partial unique） |
| event_stamps | event_id,character_id,outcome_code；联合唯一，仅实际选择者获得，不占物品容量 |
| event_outcomes | event_id PRIMARY KEY,outcome_code,frozen_choices,payload；结算唯一与可重放 |
| inventory | character_id,item_id,quantity, version；unique组合、quantity≥0、容量事务检查 |
| gift_offers | id, from_id,to_id,item_id,status,expires_at,version；接受事务中再次校验 |
| relationships | a_id,b_id, state, visibility；顺序规范 a<b+unique；blocks单独方向表 |
| memories | id, character_id,event_id,summary,visibility,occurred_at；只从已提交事实产生 |
| invitations | id, public_id_hash unique,event_id,creator_id,expires_at,revoked_at；每事件最多1活跃邀请（过期开新先标旧） |
| story_shares | public_id_hash, event_id, creator_id, redacted_payload, consent_version,expires_at,revoked_at |
| actions | id, actor_scope,idempotency_key,payload_hash,result,action_state,created_at；unique(actor_scope,idempotency_key) |
| event_log | world_id,seq,type,entity_id,version,visibility,payload,occurred_at；PK(world_id,seq) |
| jobs | id,kind,entity_id,due_at,lease_until,attempt,epoch,unique_key,status；unique(unique_key)，索引status/due_at |
| outbox | id, world_id,seq,status,attempt,next_attempt_at；unique(world_id,seq) |
| claim_codes | code_hash unique, guest_id,character_id,expires_at,claimed_by,used_at |
| budgets | account_id,day UTC,limit_micro_usd,spent,reserved,version；PK(account_id,day)，整数非负，spent+reserved≤limit（若外部账单异常额外记录差异并冻结） |
| ai_usage | id,account_id,job_id unique,reservation,actual,provider_request_id,status,started_at,settled_at |
| growth_events | id,cohort,anon_subject_hash,event_id,type,occurred_at；不含私人文本、IP原文、密钥 |
| blocks/reports | blocker_id/blocked_id unique；report id, actor,target,category,status（最少必要文本） |

## 事务及数据生命周期
动作/参与者/角色/世界 seq/outbox同事务；并发最后槽位以唯一约束兜底；模型调用外置。认领锁 guest +角色，迁移 owner 同事务 revoke及consume。预算行锁单事务预留；工作者运行使用单独权限。公共读经 allowlist DTO（或只读视图），禁止 SELECT * 回传。索引：event deadline/state、world/scene、job due、guest expires、event_log cursor、invite hash、accounts owner、budget day。游标日志24h在线窗口，30天可诊断摘要（默认待隐私评审）；guest7天+24h删除，公开分享默认30天或撤回，增长数据≤90天聚合去标识。测试分支使用合成数据，不复制真实秘密。
v0.3 另有 world_marks（结局留在镇上的变化）、account_sessions、oauth_clients / oauth_codes / oauth_tokens、login_states、scheduler_runs、rate_counters、schema_migrations；outbox 由 event_log 的有序 seq 取代，没有单独建表。
迁移文件：001 身份与小镇、002 故事/动作/任务、003 物品/社交/公开内容、004 认领与 OAuth、005 预算/增长/限流、006 记忆归属。`npm run migrate` 只向前、逐个事务、带校验和与互斥锁，已执行的文件被改动会报错。锁顺序固定：角色（按 id）→ 故事 → 任务 → 小镇。每次验证 schema约束、并发、迁移重跑和回滚计划；生产迁移需备份/恢复演练，不执行破坏性语句。
