# 同行定时采集与直播异常标记：测试与验收计划

> 日期：2026-07-19
> 状态：实施前验收合同
> 对应方案：[工程复核定版](2026-07-19-competitor-scheduled-collection-and-live-alerts-engineering-reconfirmed.md)

## 1. 测试原则

- 单元测试覆盖纯规则；repository/route 测试覆盖数据库和 API 合同；真实平台页面只在已登录人工环境做端到端验证。
- 不使用真实 Cookie、密码、令牌或用户 Profile 作为 fixture；测试用匿名/伪造来源 ID。
- P0 与 P1 的关键规则必须有反例，不能只测试“正常成功”。

## 2. P0 自动化测试

| 层级 | 场景 | 通过标准 |
| --- | --- | --- |
| Migration/repository | 企业目标必须一个主品类；达人目标只能 Buyin；访问账号可多品类 | 非法组合被拒绝，合法组合可读回。 |
| Migration/repository | 同目标同一 `scheduled_for` 重复创建 | 定时 run 仅一条；手动 run 可额外创建。 |
| Repository | 并发领取相同/不同来源的队列 | 同 run 只被一方领取；同精确来源串行；不同来源可并行。 |
| Service | 连接、设备、容器、访问账号不匹配 | 创建/改绑被拒绝。 |
| Service | 离线、无 lease、登录失效 | 分别得到 `missed/offline` 或 `login_required`；不自动补跑。 |
| Service | 登录失效范围 | 只暂停相同 `access_account_id + device_id + container_id` 的队列。 |
| Repository | 软删除同行目标 | 后续定时任务不再创建，历史 run 与快照仍可查询。 |
| Route | 创建目标、补抓、列表、审计、停用账号 | 鉴权/参数/状态码与前端合同一致。 |
| Extension migration | 安装/升级后旧配置与 alarm | `competitorSchedule` 清除、`COMPETITOR_ALARM_NAME` 不存在、旧命令被拒绝。 |
| Extension packaging | 扩展 manifest 与 Native Host | 固定 manifest `key`、extension ID 和白名单完全一致。 |
| Runtime/Electron | 同一 Profile 双启动 | 第二个 owner 被拒绝，首个 runtime 不受影响。 |
| Package | `package:collector` | 产出可安装的 NSIS 包，版本和兼容诊断可显示。 |

## 3. P0 手工端到端验收

### 达人目标

1. 在指定设备/容器手动登录抖音电商精选联盟。
2. Web 添加一个达人抖音号，绑定访问账号、设备、容器和 connection。
3. 触发手动补抓，确认 runtime 在同一容器打开页面并按抖音号检索。
4. 检查 Web run 记录含计划/实际时间、来源快照、结构化结果和证据。

### 企业目标

1. 在指定容器手动登录商家视角抖音罗盘。
2. 创建企业同行，确认必须选择且只能选择一个主品类。
3. 手动补抓，确认进入市场-达人榜单，使用该主品类和抖音号检索。
4. 将同一访问账号关联第二个品类，再创建另一个企业目标，确认两个目标互不改变主品类。

### 异常和恢复

1. 模拟 07:00 时 runtime 离线，确认 run 为 `missed/offline`，当天不会自动执行。
2. 重新上线后由人工发起补抓，确认生成独立 manual run。
3. 让平台退出登录，确认只暂停该精确来源；其它容器仍可处理任务。
4. 重新登录后解除暂停；删除目标，确认历史可查且不再新增排程。

## 4. P1 规则矩阵

| 规则 | 正例 | 必须防止的反例 |
| --- | --- | --- |
| 消耗门槛 | `spendDelta > P75` | 仅 `spendDelta > 0` 不可判效率异常。 |
| 效率条件 | 高消耗且 ROI `< P25`；高消耗且 GMV 增量 `< P25` | ROI 与 GMV 都低才判定是错误实现。 |
| 流量 | 在线或观看增量低于对应 P25 | 基线未满的单指标不得参与。 |
| 黄标 | 同一流量信号连续两窗；或同一效率信号连续两窗 | 上窗流量、下窗效率不得黄标。 |
| 红标 | 两种信号都在同一相邻两窗连续成立 | 只有当前窗双信号、上一窗单信号不得红标。 |
| 独立基线 | 流量够 7 场、ROI 未够时仍可判流量 | 一个指标缺失不可显示整体“不可判断”。 |
| 新鲜度 | 间隔 60 秒时，150 秒内仍新鲜 | 过期数据不得继续产生异常。 |
| 受限历史 | 当前场次 + 最多 12 场同直播间结束场次 | 全表取 5,000 条再过滤不允许。 |

## 5. P1 API 与界面验收

- `server.js` 创建 service/router，`src/app.js` 挂载 live-monitor route；route 测试验证可实际访问，不以未引用的模块代替。
- repository 测试断言 SQL/参数按直播间身份、窗口和结束场次限制查询；并验证其它直播间的大量数据不会挤掉所需历史。
- `/live-data` 测试四种状态：正常、黄、红、数据过期/基线建设中。
- 异常详情必须包含当前值、P25/P75/中位值（适用时）、规则、快照时间和新鲜度；不出现“因为/导致/建议”等因果性文案。
- 小屏检查表格固定目标列/横向滚动，抽屉可关闭；颜色外同时有文本、图标或状态标签。

## 6. 发布门禁

```text
P0-A migration + API tests
        ↓
runtime / extension / Web contract tests
        ↓
两类真实登录页面手动补抓
        ↓
07:00 离线、登录失效、软删除回归
        ↓
P1 domain + limited-query + route tests
        ↓
直播工作台黄/红/过期/基线建设中验收
        ↓
允许内部 3～4 人、4～5 台设备试用
```

任一项失败时不扩大终端部署范围。特别是旧本地 alarm 未清理、扩展 ID 不匹配、同 Profile 多 owner、P1 不同信号误连续、全表查询，均属于阻断发布问题。
