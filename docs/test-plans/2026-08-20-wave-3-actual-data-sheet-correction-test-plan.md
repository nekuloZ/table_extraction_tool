# Wave 3 实际数据单纠偏测试计划

**状态：** `ENGINEERING_REVIEW_FROZEN`  
**对应规格：** `docs/plans/2026-08-20-wave-3-actual-data-sheet-correction-design.md`

## 目标

验证排班不再进入实际链、直播/千川来源不串用、实际信息与审计可原子恢复，以及历史数据按实际时间正确重算。测试不覆盖 OCR 识别准确率、指标公式改版或新的前端视觉设计。

## 自动化测试矩阵

| 层级 | 场景 | 断言 |
| --- | --- | --- |
| topology unit | 同直播间、同账号、前段结束严格等于后段开始 | 合为一条链；主播更换不拆链。 |
| topology unit | 时间间隔、账号不同、直播间不同 | 必须拆链。 |
| topology unit | 跨午夜 | 用业务日期加分钟轴归一化后按同一规则判断。 |
| topology unit | 一对多、多对一、循环 | 只输出 `topology_unconfirmed`，不按 ID、更新时间或旧前序字段择一。 |
| comparison integration | `waiting`、`not_started`、已有输入但未确认 | 不进入直播对比、主播对比、聚合总值或进度分母。 |
| command topology | 输入采纳、确认前重算 | 仅传入 `recorded` 与 `waiting && has_actual_input`；`not_started` 永不参与，且复用比较的同一时间拓扑算法。 |
| command topology | 未确认前序或 `topology_unconfirmed` | 可创建/保留/采用插件、OCR、人工候选；不猜测前序、不自动确认，依赖前序的计算保持待处理。 |
| comparison integration | `recorded` 且无 `actual_streamer_id` | 保留直播证据和指标，不创建未知主播、不进入主播聚合。 |
| comparison integration | 千川有效绑定 | 主播、账号、直播间、时段和资格来自绑定直播数据单；千川只提供自身指标。 |
| comparison integration | 千川无绑定、绑定目标不存在或目标未 `recorded` | 原始千川记录保留，但不进入比较；不得查询排班补身份。 |
| qianchuan link transaction | 人工关联千川到实际数据单 | 锁定千川行和目标数据单，校验两侧 revision、目标非 `not_started` 与一对一绑定；追加关联审计。 |
| qianchuan link transaction | 改绑或并发关联 | 历史关联不改写；冲突返回 revision/唯一性错误，不能覆盖已存在的不同有效绑定。 |
| comparison integration | 比较服务依赖 | 不调用 `scheduleRepository`，不构造排班伪场次或计划缺来源候选。 |
| comparison integration | 千川来源查询 | 先选 `recorded` 直播数据单，再按 `live_data_sheet_id` 批量读取千川；不调用千川按日期/排班范围查询。 |
| lifecycle integration | 插件、OCR、人工输入 | 首次写入设置 `has_actual_input=true`；后续排班变更/取消不覆盖、不隐藏。 |
| lifecycle integration | 无输入预填单取消 | 转为 `not_started`，仅留审计且不在运营 UI/比较出现。 |
| lifecycle transaction | 实际信息修改、版本追加、整链重开、重算 | 全部成功才提交；任一步异常时当前行、上下文版本、指标版本和链投影都回滚。 |
| lifecycle transaction | 实际账号、直播间或时段变更 | 按稳定顺序锁定原/新实际分区，`FOR UPDATE` 固定点锁定受影响候选数据单后再重算；并发修改不能形成半更新相邻链。 |
| lifecycle transaction | 恢复历史实际信息 | 追加一个新版本；之前版本内容不变。 |
| regression | 103 段 `shuibeng-segments-v3.json` 历史样本 | 62 条既有接播和 4 条漏连均按实际时间构链；旧 `predecessorSheetId` 不影响结果。 |
| migration/release | `rebuildActualChainMetrics --dry-run` | 输出确定性的链数、漏连、端点歧义、无稳定主播 ID、未绑定千川统计；不写数据库。 |
| migration/release | 实际重算 | 以实际链为事务单位；单链失败完整回滚并阻止新比较入口切换。 |

## 人工验收

1. 选取三条脱敏历史样本：无输入取消、主播交接接播、无稳定主播 ID 且千川缺失；另加一条 OCR 草稿后排班变更反例。
2. 在数据单中修改实际主播、账号或时段，确认出现整链重开提示；确认后审计卡仍可查看原值、修正值、前序值和系统计算值。
3. 在直播对比查看无稳定主播 ID 场次，确认其显示为直播证据；切换主播对比后确认不出现未知主播。
4. 在千川来源中确认无绑定记录不会被归入排班主播；在绑定的实际数据单缺千川时显示“待补录”。
5. 对一条未关联历史千川记录执行人工关联和改绑，确认关联审计保留旧/新目标、操作者、原因和时间。

## 发布门槛

- 全量自动化测试通过，且新旧相反的手工前序断言已删除。
- 三条脱敏样本人工验收通过。
- `rebuildActualChainMetrics --dry-run` 统计与历史基线相符。
- 数据库索引的实际执行计划使用 `recorded` 局部索引；发布回归不依赖排班仓储。
