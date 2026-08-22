# 千川全屏结构化数据桥接工程方案

更新：2026-07-13  
状态：P1-A 结构化证据展示已实施并通过本地回归（2026-07-13）；早下播判断待真实 DOM 验证

## 1. 目标与边界

目标：把千川大屏从“截图 -> OCR”替换为“真实 DOM + 页面自身接口 -> 原始指标”，并在排班结束时将本场原始数据导入对应的千川数据单。

本方案只解决采集和入库，不改变现有千川数据单的确认、人工修正、接播扣减与最终计算规则。

### 必须满足

- 只有页面进入千川业务的“全屏指标面板”后，才允许采集完整指标。
- 采集 36 个页面原始指标；4 个派生字段继续只由服务端计算。
- 绑定唯一键是 `sourceType + roomName + accountName`。标签不参与绑定。
- 新开播只更新同一绑定的页面 URL，不重新绑定直播间和账号。
- 插件只提交原始值；接播扣减、退款修正、净成交和 ROI 由服务端计算。
- 排班结束按系统时间自动提交；支持“同步并提交”。
- 重复提交不能生成重复证据或污染数据单。
- 趋势接口数据可以保存，但趋势获取失败不能阻止 36 个原始指标导入。
- 不保存 Cookie、请求鉴权头、`msToken`、`a_bogus` 等敏感 URL 参数。

### 本期不做

- 服务端直连千川 API。
- 自动进入千川的业务全屏模式。浏览器的用户激活限制下，仍由操作员点击页面“全屏”。
- 依据“已下播”的 DOM 自动提前提交。该规则等确认稳定 DOM 后再接入。
- 投放/调控动作的业务分析。`roi2Log` 为空时只记录 `no_records`。
- 改造系统内千川数据单页面或做趋势图展示。

## 2. 现有能力与最小改动

当前项目已经有可复用的罗盘桥接链路：

```text
罗盘 content script
  -> chrome.storage.local 当前快照
  -> background 每分钟检查排班
  -> 按 schedule_entry 找到数据单
  -> POST /api/live-data-sheets/:id/import
  -> 服务端重算并保留人工修正
```

千川不应重做排班、连接、提交状态或本地重试。只替换两端的适配器：

```text
千川业务全屏 DOM / 页面接口
  -> QianchuanDashboardAdapter             [新增，插件]
  -> 复用 bridge state + 排班提交骨架      [现有，局部泛化]
  -> structured-import                     [新增，服务端入口]
  -> qianchuan-data-sheet-service          [现有，复用 applyRawMetrics]
```

这符合“先让改动容易，再实现行为”：先把现有仅限罗盘的提交骨架抽成两个 dashboard profile 都能调用的入口，再加入千川的真实数据适配器。不能在同一处复制一套 `runScheduled...`、连接状态、重试和幂等逻辑。

## 3. 架构与职责

```text
                 千川浏览器标签页（用户已登录）
 ┌───────────────────────────────────────────────────────┐
 │ content script                                         │
 │  1. QianchuanDashboardAdapter: 读 36 个语义标签       │
 │  2. page network bridge: 监听白名单响应               │
 │  3. 校验 URL 身份、全屏完整度、数据时间               │
 └───────────────┬───────────────────────────────────────┘
                 │ sanitized structured snapshot
                 v
 ┌───────────────────────────────────────────────────────┐
 │ extension background                                   │
 │ 连接来源、chrome.storage 缓存、排班到点、提交状态、重试 │
 │ 不解析业务页面；不计算任何经营指标                      │
 └───────────────┬───────────────────────────────────────┘
                 │ scheduleEntryId + raw payload
                 v
 ┌───────────────────────────────────────────────────────┐
 │ API / service                                           │
 │ 身份验证、完整度验证、幂等、保存证据、applyRawMetrics  │
 └───────────────┬───────────────────────────────────────┘
                 │
                 v
 ┌───────────────────────────────────────────────────────┐
 │ qianchuan_data_sheets                                  │
 │ raw_metrics -> normalized_metrics -> final_metrics     │
 │                 ^ 接播扣减/人工原始修正/派生指标        │
 └───────────────────────────────────────────────────────┘
```

### 3.1 插件职责

| 组件 | 责任 | 明确不做 |
| --- | --- | --- |
| `QianchuanDashboardAdapter` | 解析全屏 36 个指标、识别 `live_room_id/aavid`、输出完整度 | 不计算净成交、ROI、客单价 |
| 页面网络桥 | 只捕获 `totalTrend` 与 `roi2Log` 的响应，清洗后转交 content script | 不带 Cookie/鉴权信息出页面 |
| 通用 dashboard runtime | 缓存最近快照、检查新鲜度、按排班结束提交、防重、展示错误状态 | 不知道千川指标标签细节 |
| 抽屉 UI | 显示绑定、`36/36` 完整度、趋势新鲜度、排班、手动提交结果 | 不让标签影响来源绑定 |

### 3.2 服务端职责

| 组件 | 责任 |
| --- | --- |
| `qianchuan-data-sheets` route | 只做 schema 验证、调用服务、返回状态 |
| `qianchuan-dashboard-import-service` | 校验绑定/排班/完整度/指纹；状态化保存幂等证据并调用数据单服务 |
| `qianchuan-data-sheet-service` | 复用 `importMetrics` / `applyRawMetrics`，统一处理接播扣减、人工原始修正和派生指标 |
| repository | 查找 `schedule_entry_id` 对应的数据单、写入采集证据、实现唯一约束 |

## 4. 数据契约

### 4.1 连接与页面身份

```json
{
  "connection": {
    "id": "source-id",
    "sourceType": "qianchuan",
    "roomName": "水泵直播间",
    "accountName": "小号"
  },
  "pageIdentity": {
    "origin": "https://qianchuan.jinritemai.com",
    "path": "/board-next",
    "liveRoomId": "7661921694692559658",
    "aavid": "1861262035223552",
    "anchorId": ""
  }
}
```

- `connection` 是系统来源真相；URL 只作为当前这次直播大屏连接。
- URL 参数与已绑定来源语义不一致时，标记 `page_identity_mismatch`，停止自动提交，绝不自动改绑。
- 每个“千川 + 直播间 + 账号”一条连接；水泵大号与小号是两条独立连接。

### 4.2 36 个原始字段

全屏页面的语义标签是唯一采集键。每个字段记录 `metricKey`、`displayLabel`、`value`、`observedAt`；解析规则只接受页面真实标签，允许维护同义标签表。

| 分组 | 原始字段数 | 字段 |
| --- | ---: | --- |
| 净效 | 8 | 净成交订单数、净成交订单成本、用户实际支付净成交金额、净成交金额结算率、净成交订单结算率、1小时内退款订单数、1小时内退款金额、1小时内退款率 |
| 基础 | 10 | 整体成交订单数、GPM、观看成交转化率、整体成交订单成本、用户实际支付金额、整体成交智能优惠券金额、电商平台补贴金额、整体未完结预售订单预估金额、直播间退款金额、直播间退款率 |
| 互动 | 13 | 实时在线人数、直播间整体曝光次数、曝光观看率、直播间整体观看人数、直播间平均停留时长、直播间整体新增粉丝数、直播间评论次数、直播间商品曝光次数、直播间商品点击次数、分享次数、分享率、打赏次数、点赞率 |
| 汇总 | 5 | 整体消耗、整体支付 ROI、整体成交金额、净成交 ROI、净成交金额 |

下列四个字段不从页面写入 raw metrics，继续由 `qianchuan-sheet-metrics` 计算：商品点击率、粉丝转化率、整体客单价、净成交客单价。

### 4.3 趋势与动作证据

页面图表为 canvas，不能把像素识别当数据。只使用已经验证的页面接口：

| 接口 | 证据 | P0 行为 |
| --- | --- | --- |
| `POST /ad/api/data/v1/common/statQuery?reqFrom=totalTrend` | 5 分钟趋势点、总计；当前包括“净成交金额(元)”和“消耗(元)” | 保存，按时间排序，零值保留为 `0` |
| `POST /ad/api/data/v1/board/roi2Log` | 投放/调控动作 | 空响应记为 `no_records`，不算失败 |

趋势点保存 API key 和页面展示名，避免接口内部字段名误导经营口径：

```json
{
  "at": "2026-07-13T16:05:00+08:00",
  "values": {
    "total_order_settle_amount_realtime_for_roi2_1h": {
      "displayLabel": "净成交金额(元)",
      "value": 0
    },
    "stat_real_cost_for_roi2": {
      "displayLabel": "消耗(元)",
      "value": 12.34
    }
  }
}
```

### 4.4 正式导入接口

新增静态路由，必须放在 `/:id` 路由之前：

```text
POST /api/qianchuan-data-sheets/schedule/:scheduleEntryId/structured-import
```

使用 `scheduleEntryId` 而非让插件传任意 `sheetId`。服务端通过排班查到唯一千川数据单，再验证连接的直播间/账号，从而避免把小号数据写到大号或写错场次。

请求核心字段：

```json
{
  "payloadVersion": "qianchuan-dashboard/v1",
  "triggerType": "schedule_end",
  "connectionId": "source-id",
  "pageIdentity": {},
  "capturedAt": "2026-07-13T14:00:04.000Z",
  "rawMetrics": {},
  "completeness": { "required": 36, "observed": 36, "missing": [] },
  "trend": { "status": "available", "points": [], "totals": {} },
  "actionLog": { "availability": "no_records", "events": [] },
  "contentFingerprint": "sha256:..."
}
```

禁止字段：完整原始 URL、Cookie、Authorization、request headers、原始请求 body。

## 5. 持久化、事务和幂等

不要滥用 `snapshot_versions` 保存趋势；该字段服务于现有截图版本回退，且 JSONB 会在每次保存时整块覆盖。新增一张小而专用的不可变证据表：

```text
qianchuan_dashboard_captures
 ├─ id
 ├─ qianchuan_data_sheet_id       -> qianchuan_data_sheets.id
 ├─ schedule_entry_id             -> schedule_entries.id
 ├─ connection_id
 ├─ page_identity JSONB
 ├─ raw_metrics JSONB
 ├─ trend JSONB
 ├─ action_log JSONB
 ├─ completeness JSONB
 ├─ payload_version
 ├─ trigger_type
 ├─ content_fingerprint
 ├─ captured_at
 └─ created_at

UNIQUE(qianchuan_data_sheet_id, content_fingerprint)
INDEX(schedule_entry_id, captured_at DESC)
```

P0 采用状态化幂等导入，而不是跨越两个既有 service 的伪事务：

```text
validate payload / resolve schedule + source
        |
        v
create evidence(status=processing) ON CONFLICT DO NOTHING
        |
        +-- duplicate -> 返回 idempotent，不重算
        |
        v
qianchuanDataSheetService.importMetrics(rawMetrics)
        |
        v
mark evidence imported
```

若数据单更新失败，evidence 会标为 `failed`，同一指纹可明确重试；成功后的同一指纹直接返回 `idempotent`，不再重算。这样不修改既有 `importMetrics` 的事务边界，也保留了可追踪、可恢复的 MVP 失败状态。浏览器网络失败时，插件保留本地最近一次完整 payload 和失败状态，下一次手动或定时提交可以重试。插件不因 30 秒刷新就写入服务器，服务端只收到“手动提交”或“排班结束”两类正式证据。

## 6. 采集与提交状态机

```text
[未连接]
   | 保存“千川 + 直播间 + 账号”来源
   v
[已连接，等待业务全屏]
   | 解析到 36/36
   v
[完整快照缓存] <---------------------------+
   | 每 30 秒刷新 DOM；接口响应更新趋势       |
   |                                         |
   +-- 排班结束 / 手动提交 --> [校验] -------+
                                      |
                 +--------------------+-------------------+
                 |                                        |
           36/36 且 <=2 分钟                         不完整/过期/错绑定
                 |                                        |
                 v                                        v
            [结构化导入]                              [保留缓存 + 明确失败码]
                 |
                 v
           [needs_review 数据单]
```

硬性提交门槛：

- `sourceType === "qianchuan"`；
- 当前系统时间属于或已到达对应排班结束；
- 36/36 指标完整且原始快照不超过 2 分钟；
- 当前 URL 身份与该连接一致；
- 数据单尚未完成相同 fingerprint 的导入。

趋势状态只影响证据状态：趋势缺失时写 `trend.status = "unavailable"`，但不拦截主数据单导入。这样避免 canvas/接口短暂问题阻塞经营数据。

## 7. 分批实施与文件边界

这项工作若一次完成会触及 10+ 个文件。按下列三个批次执行，每批都可独立回滚和验收。

### P0-A：结构化 36 字段 + 手动导入（已完成）

目的：证明完整指标和正确数据单映射，不改变自动化。

- 新增 `extensions/.../qianchuan-dashboard-bridge.js`：纯 DOM 解析与数值规范化。
- 修改 `content-script.js`：注册千川 adapter、同步本地状态、抽屉显示 `36/36`。
- 修改 `background.js`：千川连接可调用既有“按当前排班手动提交”骨架；移除千川对截图流程的自动依赖。
- 新增静态 structured-import 路由和 import service。
- 新增 evidence migration/repository。
- 更新 `docs/plugin-contract.md`。

验收：手动在大号、小号各提交一场，服务端 raw metrics 为 36 个页面原始字段，数据单状态为 `needs_review`，没有自动确认。

### P0-B：趋势接口与证据保存（已完成）

目的：保存真实 5 分钟趋势，不依赖 canvas。

- 新增页面 MAIN-world response bridge，只白名单两个已验证 endpoint。
- 内容脚本校验 `window.postMessage` 来源并清洗 payload。
- trend parser 负责排序、去重、保留零值、保存 totals 和 `displayLabel`。
- 空 `roi2Log` 写 `no_records`。

验收：同一场数据单可追溯到 5 分钟趋势；接口空数据不会造成导入失败。

### P0-C：排班结束自动导入与观测（已完成）

目的：复用现有 alarm，自动在排班到点提交最近完整快照。

- 将当前仅处理 `compass_live_dashboard` 的提交循环抽成 profile-aware 入口。
- 千川只使用 `schedule_end` 和 `manual`；不启用 `live_ended`。
- 插件抽屉显示本场提交状态、失败码、最近成功时间。
- 保留现有截图链路作为一个发布周期内的显式应急操作；结构化数据可用时绝不自动回退 OCR。

验收：排班结束后最多 1 分钟提交；重复 alarm、刷新页面和手动重试均不会重复写证据。

### 后续 P1

- P1-A 已完成：千川数据单新增只读的结构化采集证据区，展示最近导入状态、`36/36` 完整度、趋势/动作状态与真实 5 分钟趋势；无趋势时不虚构零值。
- P1-A 已完成：证据查询统一脱敏页面 URL，只保留 origin 与 pathname，不回显 query 参数。
- 经 WebBridge 再次验证后，接入稳定的早下播判断。
- 若 `roi2Log` 有稳定结构，再设计投放/调控动作分析。

### P0 实施记录

- 新增 36 字段 DOM 适配器，缺字段会阻止结构化导入；四个派生字段不会从页面覆盖服务端计算。
- 新增 `totalTrend` 与 `roi2Log` 的 MAIN-world 网络桥，仅保留清洗后的趋势/动作数据；趋势缺失不阻塞主指标导入。
- 新增 `qianchuan_dashboard_captures` 证据表、repository 和 `structured-import` 静态路由；同一数据单与内容指纹只会成功导入一次。
- 罗盘与千川复用 dashboard 提交骨架；千川的手动提交和排班结束自动提交都走同一个结构化接口，并排除旧截图自动采集路径。
- 已验证：36 字段适配器、服务端导入幂等、路由、插件合约、全量测试和 dashboard build。

## 8. 错误码与用户可恢复路径

| 错误码 | 原因 | 用户下一步 |
| --- | --- | --- |
| `not_fullscreen` | 尚未进入千川业务全屏指标面板 | 点击千川页面“全屏”，等待 `36/36` |
| `partial_metrics` | 全屏 DOM 未加载完整或页面改版 | 刷新数据；仍失败则保留标签/DOM 证据排查 |
| `trend_stale` | 趋势响应超过 10 分钟未更新 | 主数据可提交，趋势标为缺失；必要时点击页面刷新 |
| `page_identity_mismatch` | 当前 URL 不属于该绑定账号/直播间 | 重新连接当前页面，不自动改绑 |
| `login_required` | 页面跳转登录或读取不到业务数据 | 在对应浏览器会话重新登录 |
| `target_sheet_not_found` | 排班/数据单未生成或映射失败 | 系统检查排班与数据单，不写入错误场次 |
| `idempotent` | 相同内容已成功保存 | 显示“已提交”，不重复写入 |
| `import_failed` | 服务端校验或事务失败 | 保留本地完整 payload，允许重试 |

## 9. 测试计划

```text
页面全屏 DOM
  ├─ 36 标签完整 -> 可以缓存/提交
  ├─ 普通页 7 个卡片 -> not_fullscreen
  ├─ 标签缺失/页面改名 -> partial_metrics
  └─ “1.36万”与“13632 + 万提示” -> 数值解析正确

趋势 API
  ├─ 5 分钟点含 0 -> 保留 0
  ├─ 乱序/重复 timestamp -> 排序且确定性去重
  ├─ totals -> 保存
  └─ roi2Log {} -> no_records，不失败

提交
  ├─ 正确 room + account + schedule -> 写正确数据单
  ├─ URL 身份不匹配 -> 拒绝，不改绑定
  ├─ 同 fingerprint 重试 -> idempotent
  ├─ 排班结束 -> 一分钟 alarm 自动提交
  ├─ 手动提交 -> 同一条服务路径
  └─ 导入后 -> 服务端接播扣减与派生指标生效

失败恢复
  ├─ 后端 5xx -> 本地状态 failed，payload 保留
  ├─ 下一轮重试 -> 成功后只有一条 evidence
  └─ 趋势缺失 -> raw metrics 仍导入，evidence 标注 unavailable
```

最低执行命令（实施时按新增文件名补齐）：

```powershell
node --test test/qianchuan-data-sheet-service.test.js test/qianchuan-sheet-metrics.test.js
node --test test/qianchuan-dashboard-adapter.test.js test/qianchuan-dashboard-import.test.js
node --test test/plugin-contract.test.js
npm run build:dashboard
```

还需一次人工验收：通过 Kimi WebBridge 读取真实千川全屏 DOM，分别验证水泵大号、小号各一场；禁止以截图或肉眼抄数作为验收依据。

## 10. 工程决策

1. **复用而不是复制**：排班、连接、本地提交状态复用罗盘桥接，千川只增加 adapter。
2. **证据专表**：趋势是时间序列证据，不塞进 `snapshot_versions`，避免后续回退和存储职责混乱。
3. **服务端为唯一口径**：插件没有最终指标和接播扣减逻辑，避免前后端口径分叉。
4. **先手动、后自动**：先验证两个账号的真实导入，再开启排班结束自动导入；这是可逆的渐进发布，而不是一次性替换。
5. **失败不猜测**：错绑定、不完整、数据过期都明确失败，不用旧 OCR 结果偷偷兜底。

