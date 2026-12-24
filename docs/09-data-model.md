# 数据模型
独立Neon PostgreSQL。accounts、guest_sessions(secret_hash,expires_at)、characters(owner_id,guest_id,world_id,mode,version,location_id)、worlds(clock,version)、events(type,state,deadline,payload,seq)、participants、relationships、memories、invitations、actions(idempotency_key,status)、budgets(limit,spent,reserved)、outbox。外键、唯一约束、事务及公开视图隔离。
