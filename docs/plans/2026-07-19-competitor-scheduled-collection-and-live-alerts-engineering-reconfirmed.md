# 同行定时采集与直播异常标记：工程复核定版

> 日期：2026-07-19
> 状态：已确认，可进入实施
> Supersedes: `2026-07-18-competitor-scheduled-collection-and-live-alerts-engineering-confirmed.md`、`2026-07-18-competitor-scheduled-collection-and-live-alerts-design-confirmed.md`
> 关联验收：[测试与验收计划](2026-07-19-competitor-scheduled-collection-and-live-alerts-test-plan.md)

## 1. 一句话结论

P0 采用“服务器排程与审计 + 单一 `collector-runtime` 本地执行 + 浏览器扩展页面桥接”的三层结构，在每天 07:00（Asia/Shanghai）采集同行最新可见历史列表；P1 在既有直播工作台内按“同直播间、开播第 N 个 10 分钟、最近已结束 7～12 场”的动态基线标记异常。网页持续作为老板和运营共用的查看、配置与审计入口，Electron 只安装于采集电脑。

## 2. 已确认边界

### 本期交付

- P0：手动添加同行目标、每个同行一个主品类、每天 07:00 定时采集、手动补抓、采集来源和终端状态管理、完整运行审计。
- P1：流量/在线下滑，以及消耗高但 ROI 或成交结果变差的黄/红异常标记与事实时间线。
- 终端：Windows 安装包、登录启动、托盘常驻、手动重新安装升级、扩展/运行时兼容诊断。

### NOT in scope

- 千川素材数据采集与素材分析。
- 批量导入同行、自动给同行分类、一个同行多主品类。
- 自动切换/托管抖店登录、上传 Cookie、密码、令牌或浏览器 Profile。
- 站外通知、手机推送、自动经营归因、自动处置异常。
- HTTPS、域名备案、复杂终端登录体系、自动更新、代码签名与多租户能力。

## 3. 已有能力与必须修正处

| 项目 | 已有实现 | 本期处理 |
| --- | --- | --- |
| 平台页面入口 | Buyin、Compass、Qianchuan 已有扩展/会话链路 | 在真实已登录页面完成 DOM 校验后再实现同行采集适配器；不得猜测选择器。 |
| 终端单写入 | `browser_session_connections` 与既有 container lease 已能限制连接写入 | P0 必须直接接入该租约，不建立第二套锁。 |
| 旧同行定时器 | 扩展安装/启动会恢复本地 `COMPETITOR_ALARM_NAME` 并自行采集 | 做一次性迁移清理，迁移后服务器是唯一正式排程入口。 |
| P1 草稿 | 已有 `live-monitoring`、`live-monitor-service`、`live-monitor` 草稿 | 补齐阈值、同信号连续、受限查询、路由挂载和测试后才算可用。 |
| 当前快照字段 | Qianchuan bridge 已有在线、观看、消耗、GMV | 本期“成交结果”固定解释为窗口 `GMV` 增量；不额外承诺成交人数/件数。 |

## 4. P0 数据与所有权模型

### 4.1 实体

```text
competitor_access_accounts
  └─ competitor_access_account_categories   # 一个访问账号可覆盖多个品类

competitor_watch_targets                     # 一个同行仅一个主品类
  └─ competitor_collection_runs              # 定时/手动采集及证据
```

建议字段如下。所有时间统一保存为 UTC，展示与排程按 `Asia/Shanghai` 解释。

| 表 | 关键字段 | 规则 |
| --- | --- | --- |
| `competitor_access_accounts` | `id`、`name`、`status` | 只保存业务标识与启停状态，绝不保存密码/Cookie/Profile。 |
| `competitor_access_account_categories` | `access_account_id`、`category_id` | 一个访问账号可关联多个品类。 |
| `competitor_watch_targets` | `douyin_account_id`、`target_kind`、`primary_category_id`、`access_account_id`、`source_type`、`device_id`、`container_id`、`browser_session_connection_id`、`deleted_at` | 企业号必须有且仅有一个主品类；达人号用 Buyin，企业号用 Compass。固定来源为直接字段，不另建来源映射表。 |
| `competitor_collection_runs` | `watch_target_id`、`trigger_type`、`scheduled_for`、`business_date`、`status`、`captured_at`、`target_snapshot_json`、`source_snapshot_json`、`result_snapshot_json`、`error_code` | 创建时写入完整快照，目标软删除后仍可审计。 |

### 4.2 固定来源与既有租约的衔接

每个目标保留已经确认的业务固定来源字段：`access_account_id + source_type + device_id + container_id`。额外直接保存 `browser_session_connection_id`，不引入第二张“来源映射表”。

- 创建/编辑目标时，服务端验证该连接属于所选设备与容器，并与 `source_type`、访问账号匹配。
- 同一精确来源共用一个既有 connection；其内部 `room_name` 使用系统保留值 `competitor-source:<access_account_id>:<device_id>:<container_id>`，不与真实直播间混用。
- 执行前必须取得该 connection 的现有有效 lease。任务表抢占只管“哪个任务先执行”，浏览器实际控制权仍由既有 lease 兜底。
- 改绑只影响未来任务；已创建 run 的 `source_snapshot_json` 永不回写。

这样保持业务模型直观，又让“一个账号 + 一台设备 + 一个容器”始终只有一个运行时可写。

### 4.3 约束、幂等与软删除

```sql
CREATE UNIQUE INDEX competitor_scheduled_run_once
  ON competitor_collection_runs (watch_target_id, scheduled_for)
  WHERE trigger_type = 'scheduled';
```

- `scheduled_for` 是每日 07:00 对应的计划时点；同一目标同一计划时点只能创建一条定时 run。手动补抓不受此唯一约束，必须单独记录实际发起/完成时间。
- 任务领取在事务中以状态过滤并使用 `FOR UPDATE SKIP LOCKED`（或等价原子 `UPDATE ... RETURNING`）完成；不得先读后写。
- 为待领取 run 建立 `(status, scheduled_for)` 索引；为精确来源队列建立 `(access_account_id, device_id, container_id, status, scheduled_for)` 索引。
- 删除目标是软删除：停止未来排程、取消尚未领取任务，保留历史 run、目标快照和来源快照，并在 Web 标为“已删除目标”。已被引用的访问账号只允许停用。

## 5. P0 任务流程

```mermaid
flowchart LR
  A[服务器 07:00 创建定时 run] --> B[精确来源队列原子领取]
  B --> C{终端在线且 lease 有效?}
  C -- 否 --> D[missed/offline，不补跑]
  C -- 是 --> E[collector-runtime 唤起既有容器]
  E --> F{平台仍已登录?}
  F -- 否 --> G[login_required，仅暂停该精确来源]
  F -- 是 --> H[扩展在真实页面采集]
  H --> I[服务器持久化结果和证据]
```

1. 服务器在每天 07:00（Asia/Shanghai）为全部未删除且启用的目标创建定时 run。
2. 只有与 run 的 `device_id + container_id` 对应、心跳新鲜且持有 connection lease 的 runtime 可以领取。
3. 未在线或 lease 不可用：run 记为 `missed/offline`，当天不延迟、不自动补抓。
4. 平台掉线：run 记为 `login_required`，仅暂停完全相同的 `access_account_id + device_id + container_id` 来源；其它来源继续执行。
5. 老板/运营可在 Web 对已登录来源发起“补抓”。补抓生成 `trigger_type=manual` 的新 run，不覆盖原定时结果。
6. 达人目标到抖音电商精选联盟按抖音号检索；企业目标到抖店罗盘市场-达人榜单按抖音号及该目标主品类检索。

## 6. collector-runtime、Electron 与扩展

### 6.1 唯一运行时边界

`collector-runtime` 是唯一拥有以下资源的本地进程：浏览器 Profile、容器配置、workstation identity、服务器任务轮询和浏览器启动权限。现有按需 `browser-session-agent` 拆为可复用 runtime 模块，由 Electron main process 启动、守护或重连。

- Electron renderer 只是终端管理界面，经本地 RPC 调用 runtime；不能直接启动浏览器或写 Profile。
- Native Host/扩展仅负责把真实网页 DOM 任务转发给 runtime，并回传结构化结果；不保存登录态副本。
- 一个 runtime 同一时间只管理自己的 Profile 根目录；出现 Profile lock 时明确报错并禁止第二个控制者接管。
- Web 端不控制本地浏览器，只显示终端、会话、来源和任务状态。

### 6.2 发布与兼容

- 新增 `package:collector`，产出 NSIS Windows 安装包；版本文件发布到固定内部 Seafile 目录，人工下载重装升级。
- 首版无自动更新、无代码签名。Electron 显示当前版本、runtime 连通状态、扩展版本及“重新安装指引”。
- 浏览器扩展独立发布，保留现有 manifest `key` 和扩展 ID；Electron 不内嵌、重签或重新生成扩展。Native Messaging 白名单与该 ID 一并回归测试。

### 6.3 旧扩展定时器迁移

首次升级时执行且仅执行一次：

1. 清除旧 `competitorSchedule` 配置；
2. 删除 `COMPETITOR_ALARM_NAME` alarm；
3. 禁用旧本地排程与旧 `COMPETITOR_*` 命令；
4. 旧版本终端在 Web 标记“需要升级”，服务器不向其派发新任务；
5. 新版本只接受服务器创建、runtime 领取的任务。

该迁移防止升级后“扩展本地 07:00 + 服务器 07:00”双跑。

## 7. P1 异常计算

### 7.1 基线

基线粒度固定为：**同一直播间 + 开播第 N 个 10 分钟窗口 + 最近已结束 7～12 场**。

- 每个可用指标独立计算 P10/P25/P50/P75；正常区间为 P25～P75。
- 指标不足 7 场时，该指标显示“基线建设中”，但不阻塞其它已有基线指标的判断。
- Qianchuan 窗口使用 `qianchuanOnlineViewers`、`qianchuanViewers`、`qianchuanSpend`、`qianchuanGmv`；`gmvDelta` 是本期“成交结果”的唯一口径。
- 快照新鲜度由采集端上报 `expected_capture_interval_seconds`。默认 60 秒；`last_capture_age <= 2 × interval + 30 秒` 才参与判断。过期时只显示“数据已过期”，不新增异常。

### 7.2 判定规则

```text
traffic_signal = online_viewers < baseline.online_viewers.P25
              OR viewers_delta < baseline.viewers_delta.P25

efficiency_signal = spend_delta > baseline.spend_delta.P75
                 AND (roi < baseline.roi.P25
                      OR gmv_delta < baseline.gmv_delta.P25)
```

- 黄标：`traffic_signal` 或 `efficiency_signal` 中任一**同类信号**在相邻两个 10 分钟窗口均成立。
- 红标：两类信号都在**同一对相邻窗口**连续成立。
- 禁止用“前两窗 `severity !== normal`”代替同信号连续；流量后接效率不能形成黄标，上一窗非双信号、当前窗双信号不能形成红标。
- 暂不做病因判断。详情只展示当前值、对应基线分位值、触发规则、快照时间和数据新鲜度。

### 7.3 受限查询与运行接入

- 新建按直播间身份查询的 repository 方法：当前场次窗口 + 最多 12 场历史已结束场次；禁止通过全局 `listRuns({ limit: 5000 })` 再在内存中过滤。
- 先继续以 capture run 的原始快照 JSON 为事实来源；为直播间身份、窗口序号、结束状态等 JSON 表达式增加对应索引。当前规模不新增派生宽表。
- `live-monitoring` 负责纯计算，`live-monitor-service` 只组织受限数据，route 只负责输入输出。必须把 router/service 挂入 `src/app.js` 与 `server.js`，否则草稿不视为已交付。

## 8. Web 与终端界面落点

- `/competitors` 保留现有“同行分析”为默认页，新增并列本地 tab“采集管理”；不加全局导航。
- 采集管理依次展示：今日 07:00 状态带、同行目标表、访问账号/品类/会话来源、终端状态、任务历史。创建目标用抽屉，手动补抓先二次确认。
- `CompetitorsView.jsx` 只保留 tab 壳和既有分析视图；新增 `frontend/dashboard/src/competitors/collection/` 承担 API、表格和抽屉，避免继续膨胀单文件。
- `/live-data` 首屏增加常驻状态带，当前页面展开异常时间线；黄/红以事实卡片展示，不做独立监控大屏。
- 移动端保留表格横向滚动和固定目标列，详情进入抽屉；错误、空态、登录失效和基线建设中均有文本状态，不只靠颜色。

## 9. 失败模式与用户可见结果

| 场景 | 系统行为 | 用户可见结果 |
| --- | --- | --- |
| 07:00 终端离线 | `missed/offline`，不补跑 | 今日状态带提示未采集；可手动补抓。 |
| 平台登录过期 | `login_required`，仅暂停精确来源队列 | 指引在对应终端/容器手动登录。 |
| 浏览器 Profile 被占用 | runtime 拒绝第二控制者 | 终端显示 Profile lock 与释放指引。 |
| 扩展过旧/ID 不匹配 | runtime 不接任务 | Web 与 Electron 显示“需要升级扩展”。 |
| 插件 DOM 结构变化 | run 失败并保留原始错误/页面证据 | 不写入伪造数据，可定位适配器。 |
| 数据采集过期 | P1 停止新增判断 | 状态带显示“数据已过期”。 |
| 基线未满 | 单指标不判定 | 时间线说明哪些指标仍在建设中。 |

## 10. 实施顺序与并行边界

### 阶段 P0-A：先建立可验证的服务器合同

1. 迁移、repository、排程、原子领取、软删除、审计 run 和 REST API。
2. 注册/校验 `browser_session_connection_id` 与既有 lease 的衔接。
3. API、repository、迁移测试通过后冻结请求/响应合同。

### 阶段 P0-B/C/D：在合同稳定后并行

| 工作流 | 文件/职责所有权 | 前置 |
| --- | --- | --- |
| Collector/Electron | runtime 抽取、Electron main/renderer、NSIS 打包、Profile lock | P0-A 合同 |
| 扩展 | alarm 迁移、服务器任务协议、Buyin/Compass DOM 适配 | P0-A 合同与真实页面验证 |
| Web | `competitors/collection` feature、采集管理 tab、任务状态 | P0-A 合同 |
| P1 | domain、受限 repository、route、`/live-data` 状态带 | 当前快照合同稳定 |

不同工作流使用独立 worktree；任何人不得重写 `CompetitorsView.jsx` 的既有分析部分或修改其它工作流拥有的目录。合并顺序为 P0-A → 各并行工作流 → P1 → 真实平台端到端验收。

## 11. 实施任务清单

| ID | 任务 | 完成条件 |
| --- | --- | --- |
| T1 | P0 数据迁移与 run queue | 约束、索引、软删除、快照、原子 claim 测试齐全。 |
| T2 | P0 服务 API/排程 | 07:00、补抓、精确来源暂停、审计列表可用。 |
| T3 | collector-runtime 与 Electron | 唯一 Profile owner、RPC、登录/任务/错误状态、NSIS 安装包。 |
| T4 | 扩展迁移与 DOM 适配 | 旧 alarm 清理、旧命令拒绝、扩展 ID 保持、真实页面采集通过。 |
| T5 | 同行采集管理 Web | 新 tab、抽屉、状态、无障碍文本与移动端表格完成。 |
| T6 | P0 自动/手工验收 | 全部 P0 用例和真实登录页回归通过。 |
| T7 | P1 领域计算与受限读取 | P75/P25、独立基线、同信号连续、新鲜度和 query 上限通过。 |
| T8 | P1 API 与工作台界面 | router 挂载、状态带、时间线事实详情完成。 |
| T9 | P1 自动/手工验收 | 规则矩阵、性能边界和页面状态通过。 |

## 12. KISS / YAGNI / DRY / SOLID 检查

- **KISS**：一个固定来源直接存于目标，且只复用一套既有 lease；P1 只输出黄/红事实，不增加通知中心和归因系统。
- **YAGNI**：不做素材、批量、多主品类、自动登录、自动更新或数据宽表。
- **DRY**：浏览器启动、Profile 管理与设备身份收敛到唯一 runtime；不复制 Native Host/Electron 的控制逻辑。
- **SOLID**：领域计算、受限读取、HTTP route、DOM bridge 和终端 UI 各自单一职责；P1 指标和平台采集器通过明确合同扩展。

## GSTACK REVIEW REPORT

### 审查结论

- 设计复核：已完成，界面与交互范围已确认。
- 工程复核：已完成，数据模型、租约、运行时边界、发布、异常规则、查询边界、测试门禁均已确认。
- 独立反方审查：已完成；其关于旧 alarm 双跑、P1 草稿偏差、全表查询、Profile 双管理和扩展 ID 的问题均已纳入本定版。
- 未执行代码改动；本轮产物为实施合同与验收计划。

### 运行限制

当前环境未提供 `gstack-review-log`、`gstack-decision-log`、`gstack-review-read` 及 `jq`，因此无法写入其约定的外部 review/decision/task JSONL 账本。本文件与关联测试计划是本轮可审计的本地定版产物。

NO UNRESOLVED DECISIONS.
