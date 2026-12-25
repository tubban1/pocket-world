# 05 世界运行时 v0.3

## 分层
Domain 是纯确定性状态机（输入命令、服务器时间、seed→结果/新状态/事件），所有入口走同一个 Application 命令服务。MCP、Web、后台不是三套业务。Postgres 是权威存储。Vercel 请求函数不得依赖进程内定时器或内存维持世界；持续生活由有锁的持久调度 worker 负责，P0实测现有计划/成本可支持的调度方式。Neon作为持久化层而非游戏循环。免费用户不需要每秒执行模型。
时间 UTC 毫秒，服务器决定 now；客户端渲染本地位置插值，移动路径与 started_at、arrive_at 由服务器给出；到时任务只提交一次。事件时钟与动画分离，后台可按 due_at 批量处理；休眠房间不做无效 ticks。目标规则托管观察时延 P95≤10s（需验证部署调度，不支持则用明确标注的按分钟模式，不虚称实时）。动画 30fps 基线、60fps目标。

## 事务流程
每条命令 actor/role/owner 校验→幂等查找（同作用域同key同payload返回旧回执；异payload 409）→行锁（角色、事件按固定顺序）→expected_version/epoch检查→规则校验→原子业务变更、角色/事件 version+1、world stream seq、action receipt、outbox→提交。无效请求零副作用。事件结算在锁内冻结选择，outcome_id唯一。并发加入最后一个槽只有一个成功；deadline前以服务端提交时间为准。锁排序和短事务，模型调用不在事务内。
调度 job(id,kind,entity_id,due_at,lease_until,attempt,epoch,unique_key)，领取用 SKIP LOCKED，租约到期恢复，幂等键防重复，最多3次退避；失败进死信、告警，不能吞事件。认知输入快照+先预算预留→外部调用→重新校验 epoch→结算与动作分别记录。已过期 job 不追赶大量历史推理；按截止时间做一次结算。
## 同步
snapshot{world_id,server_time,revision,cursor,characters,events} 为授权投影；cursor 是世界序列。get_world_updates(after_cursor,limit) 返回有可见性过滤的 changes、next_cursor、has_more、server_time；隐藏记录仍推进扫描游标，避免漏后续事件。游标有效期24h，过期返回 cursor_expired 并重新 snapshot。事件 envelope {seq,type,entity_id,version,occurred_at,data}，客户端按 seq 去重，按 entity version 防倒退。初始 snapshot 与 cursor 同读视图。事件引用与实际可见字段过滤，不能泄露私有实体存在。
v0.3 网页与 MCP App 都用增量轮询：故事里等人时 1.8 秒，平时 3 秒，隐藏时 15 秒，失败时退避并提示“正在重新连上”；没有使用 SSE，因为函数平台按连接时长计费。MCP App 优先从框架内直接请求本站，被宿主禁止时才走 tools/call，失败退避并展示 stale，暂停隐藏页，不承诺宿主持续可见；无推送能力则用户主动刷新。传输中断≠世界停止。UI仅插值，不编造服务器行为；手动动作确认后立即刷新。
## 部署和可观测性
环境 dev/test/prod 隔离，每个环境可用 `DB_SCHEMA` 再隔一层。发布产物是 `.vercel/output`：静态白名单（首页、图标、assets、art、fonts）加一个函数，仓库其余内容不会上传。
调度有两种开法，可以同时开，任务有租约不会重复执行：
- **独立调度器**（推荐）：`npm run worker`，任何能长期运行 Node 的地方都行，任务通常在 1 秒内被取走。
- **定时请求**：每分钟请求一次 `/api/cron/tick`（`Authorization: Bearer $CRON_SECRET`），每次工作最多 50 秒，中间每 3 秒检查一次。
此外，有人玩的时候，请求函数会在回答之后顺手处理几个到期任务。这只是缓冲，不能代替上面两种：没有它们，所有人离开后小镇会停下。
请求日志 correlation_id、动作ID、origin、状态、延迟、预算；无凭证、私聊内容。健康接口只报告服务可用性，不暴露数据库 host/密钥。告警：scheduler lag、死信、预算对账差异、失败率。
角色与事件对外并发版本统一为 version；world snapshot 的 revision 是世界投影版本，不与角色 version 混用。
