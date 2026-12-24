# 02 游戏规则与内容系统 v0.2

## 角色与地图
地点 ID：home、square、cafe、garden、woods。边：home-square、square-cafe、square-garden、garden-woods（双向）。初始角色在 square。每条边10秒，服务端计算路径、到达时间；移动途中可观察但不能采集/交谈；允许取消尚未完成的移动，当前位置回上一节点。单人角色昵称1–24字符、外观从原创资源列表选；无真实姓名要求。玩家和 NPC 明确标识。
角色：energy 0–100（初始80），inventory（仅虚拟物件，最多8格），location、travel、mode、revision、control_epoch、traits（好奇/社交/安静，非心理测评）、recent memories（已确认事实）、关系状态。没有饥饿惩罚、死亡、负债或登录奖励。关系由共同完成行为更新，用户可屏蔽；不公开关系强度。
每个角色最多1个进行中事件和1个待处理动作；世界默认一个共享小镇房间，满50玩家后分房，受邀者可进入邀请所在房间（显式确认并保留原房角色状态，首版禁止跨房同时行动）。NPC 首发6位：店主、园丁、修理师、邮差、探险者、活动主持；20位为扩容目标，不冒充用户。

## 动作规则（基准参数需试玩调优）
| 动作 | 前置 | 结果 |
|---|---|---|
| move | 静止、地点有效 | 10s/边，花费2能量/边；不足拒绝 |
| rest | home/cafe，静止 | 30秒恢复15，最高100；可取消 |
| talk | 同地点、未屏蔽、对方可互动 | 模板短句/明确文本，产生日志，不强制关系 |
| gather | garden/woods、可用资源 | 10秒，消耗5能量，获得1件材料；同角色同地点120秒冷却 |
| craft | 静止，材料足够 | 消耗2材料、5能量，产出1纪念物（容量先检查） |
| gift | 同地点、拥有物件、接收者同意 | 原子转移；首版只非付费物品 |
| start_event | square/cafe/garden，资格、无活跃事件 | 生成模板实例、发起者角色及期限 |
| join_event | 活动OPEN/ACTIVE、剩余空位、角色无其他事件 | 占用角色槽；需接受邀请或公开加入 |
| submit_choice | ACTIVE、已参与、对应选项未失效 | 提交当前轮决策；可在锁定前变更，version冲突提示 |
| leave_event | 非终态 | 释放角色槽、关闭自己的选择权限；保留审计 |
| create_invitation | 已参加且事件有空位 | 有效期≤事件期限的公开加入链接，可撤销 |
所有写操作校验权限、版本、幂等键、冷却、资源与事件状态；拒绝时无扣减。不能做未定义动作。资源仅用于可选探索/纪念，主事件不因微交易或缺乏材料强迫分享/付费。

## 事件通用状态机
OPEN（至少发起者，槽位待填）→ACTIVE（发起者选择开始或首位选择，仍可开放槽位）→RESOLVED（满足结算条件或期限后按已选分支收束）/EXPIRED（无有效动作）/CANCELLED（无参与者或管理员安全处理）。终态不可改写。事件保存 template_version、seed、slots、eligible choices、deadline、round、frozen choices、outcome_code。默认 10 分钟；玩家选择独自继续可立即锁定并结算；不因好友迟到永久卡死。接收者无需等发起者在线。
一个事件结算一次；参与者读到相同 outcome_code。AI 可生成摘要但不能决定事实、追加未执行内容、选项或奖励。未选择使用模板默认值，NPC 替补须明确标识。可观摩但不能修改终态。

## 首发三个模板（唯一规则来源）
E01 月亮灯：square，2槽（调查者/观察者）；期限10分钟。A 选择 woods/cafe，B 选 verify/backup。两人齐备并选择即冻结；A woods + B verify → FOUND（找到原灯）；A cafe + B verify → REPAIRED（修好备用灯）；B backup 或单人默认 → CANDLE_FEST（改办烛光节）；双方均无有效选择则 EXPIRED。每名实际参与且有有效选择者获得对应纪念印记（不占背包、不具交易价值）。B 独立线索根据 seed 从等价文本表选择，不改变真值。
E02 秘密树屋：garden，2–3槽（设计者/材料员/装饰者，可选）；A选 canopy/ground；B选 wood/reeds；可选第三方选 flags/flowers。A canopy+B wood→TREEHOUSE；其他组合→GARDEN_HIDEOUT；装饰者改变视觉后缀但不改变基本结局。单人默认 reeds；deadline后用已选值结算。不得用随机模型投票判定。
E03 神秘邮包：cafe，2槽（寻主者/译码者）；A选 square/garden，B选 open_clue/ask_postman；按固定映射 square+open_clue→DELIVERED，garden+ask_postman→DELIVERED，其他→RETURNED_SAFE；单人默认 ask_postman。物件为虚构，禁止收集真实地址，结局留下邮戳。

## 事件生成与节奏
手动 start_event 或服务端机会触发（规则NPC可发起），以地点、可用槽位、最近事件类型、角色目标为输入，从合法模板候选按确定性 seed 加权抽取。每房间最多3个开放事件，每角色同模板冷却60分钟；角色可关闭自动邀请。每5分钟评估机会，仅当房间有活动玩家或有效托管角色；无需求不调用模型。模型只可提案模板/公开叙事；参数、参与资格、时间、资源与结局由引擎验证。不得生成无限任务或靠聊天量刷成长。分享从真实事件派生；拒绝、过期、屏蔽是正常分支。


## 规则细化（v0.2）
材料 ID: wood（woods）、reeds（garden）；配方 lantern_ornament = wood×1+reeds×1，产出 souvenir_lantern；背包容量按不同 item_id 槽位计，stack每格最多10件。赠送请求120秒过期，未同意不扣资源，接收时重验容量；同一物品的多个 offer 不预扣，只有最先有效接受成功。纪念印记独立于物品容量。事件 start_event 要求模板对应地点；加入/选择可远程完成（为异步社交），不要求移动；地图上展示真实地点，不能伪造角色到场。开放的邀请只给加入资格，create_guest_character 的 invitation_id 仅定位房间，不自动占槽。跨房迁移首版仅角色静止且无活动事件时允许，显式加入同一事务。
截止处理：存在至少一个有效选择时结算；缺失选项 E01 A默认woods/B默认backup，E02 A默认ground/B默认reeds，E03 A默认square/B默认ask_postman。无有效选择则 EXPIRED。solo_finish 仅发起者且没有其他真实已加入参与者时有效；已加入第三角色则 E02 等第三角色选择或离开/截止，未加入时两名核心参与者选择即可结算。事件副本固定版本；视觉装饰只用实际第三方选择或明确默认。

## 补充：资源与角色行为参数
首版资源：garden花材、woods木材；每次采集一种材料，recipe souvenir 消耗任意两件材料，产出纪念物。库存按件计8格；同种物品也占格。赠礼邀请60秒过期，接收时再次检查同地点、容量和所有权；过期不扣物。移动取消不退已扣能量，休息取消不恢复。NPC默认能量80，低于20优先休息；店主在cafe、园丁在garden、修理师在square、邮差在cafe/square、探险者在woods、主持在square。每60秒按合法动作和目标评分决策；同分以稳定seed打破。无合法动作则等待。NPC不得冒充真实好友填充传播指标。事件ID映射见06。
