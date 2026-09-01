# 多直播间账号与飞书发送配置：工程测试计划

生成：2026-08-31  
分支：`codex/release-schedule-fix-on-1.1.193`  
仓库：`table-extraction-tool`

## Affected Pages/Routes

- `/schedule`：直播间名称/品/可用账号、跨房账号冲突、排班创建与编辑。
- `/live-data`：实际数据单的账号、完整实际时段、续播分段与计划快照隔离。
- `/browser-sessions`：两台机器的重新绑定、`account_target_v1` capability、切换门禁。
- 插件自动上传：`accountId + capturedAt` 的唯一候选、`match_basis`、选择令牌二次校验。
- 排班发送配置与发送记录：多房汇总、状态未知、撤回和历史单房记录兼容。

## Key Interactions to Verify

1. Phase 1 导入文字账号候选后，历史文本不被自动合并；每个确认账号都可列出引用房间。
2. 对某账号切流时，未来排班、进行中/待处理数据单存在未实名绑定即返回 `ACCOUNT_CUTOVER_BLOCKED`；已结束历史可保持只读未解析。
3. 两间房使用同一账号的非重叠排班成功；并发写入重叠时段时，排班 mutation 和数据单 lifecycle 只有一笔成功，失败方为 `ACCOUNT_TIME_CONFLICT`。
4. 计划投影数据单的插件候选标记 `schedule_projection`；完整保存实际起止后标记 `actual_confirmed`。两者都不允许插件直接回查 `schedule_entries`。
5. 实际根数据单、`segment_no` 续播、千川投影的有效账号占用不重复；千川永不参与 guard。
6. 两台插件均上报 `account_target_v1`、完成重绑和上传冒烟前，服务端拒绝启用新账号目标；完成后共享账号可按时段唯一定位。
7. 一个发送配置包含多个房间时只产生一条汇总消息；空排班明确显示；未知投递不自动重发；从记录撤回正确的冻结消息。

## Automated Coverage

| 层级 | 新增或扩展测试 | 关键断言 |
|---|---|---|
| Domain | `effective-account-interval` | Asia/Shanghai 跨日、半开区间、同根计划/实际替代、`match_basis`。 |
| Service | schedule / live-data guard | 创建、编辑、整日替换、补排、取消、实际修正、续播、插件手动确认均传递旧新账号。 |
| PostgreSQL gate | 跨 service 并发 | 两个事务竞争同账号，稳定锁序、无死锁、仅一笔提交。 |
| Migration | 身份、发送记录、连接 | 旧文本、旧单房记录、两机插件 installation 可回放且保持可读。 |
| Browser/plugin integration | capability 与令牌 | 缺 capability/重绑/冒烟任一项即拒绝；唯一/零/多候选和 token 失效可预测。 |
| UI/E2E | 排班、数据单、发送配置 | 冲突提示、匹配依据、切流阻断清单、汇总预览和撤回路径。 |

## Release Gates

1. `npm run test:serial` 通过。
2. 新增 PostgreSQL account interval verifier 从可丢弃本机库完整回放迁移并通过。
3. 浏览器 Agent/扩展打包契约测试通过；两台安装都记录 `account_target_v1`、重绑和上传冒烟结果。
4. 共享账号跨房 -> 插件唯一目标 -> 飞书多房汇总 -> 记录撤回的端到端冒烟通过。
5. 每一阶段回退开关演练成功，且不删除新表、快照、审计或历史记录。

## Manual Acceptance

- 在两间直播间给同一确认账号创建相邻时段，再尝试创建重叠时段。
- 修改一场实际结束时间并新增续播，确认实际导出和账号占用均只计算实际分段。
- 用两台已升级浏览器分别登录并确认插件状态显示新目标能力、目标数据单和匹配依据。
- 发送包含有排班与无排班直播间的汇总消息，并在发送记录中执行撤回。
