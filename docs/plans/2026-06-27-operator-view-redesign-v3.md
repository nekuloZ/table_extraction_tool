# 运营视角日报模板化重构设计

> ⚠️ **本计划已过时（superseded）**
>
> 当前 `/live-comparison` 已不再使用「老板 / 运营 / 主播」角色切换，运营视角日报设计已被废弃。当前架构见 `docs/modules/live-comparison.md` 和 `docs/modules/qianchuan-comparison.md`。
>
> 本文档保留仅作历史参考，不应作为实现依据。

> 版本：v3.0（已废弃）
> 日期：2026-06-27
> 状态：已过时，被当前数据源切换架构取代

---

## 1. 设计目标

老板已否定当前运营视角。本次重构完全参考现有「主播业绩日报」模板，把 `/live-comparison` 的「运营」角色改为**团队化日报视图**：

- 每个直播间作为一个「团队」（A 团队 / B 团队）
- 顶部展示全局 KPI
- 每个团队独立展示：团队汇总、冠军、GMV 排名、效率排名、详细数据表、行动建议
- 底部展示总体摘要

---

## 2. 团队定义

| 团队 | 对应直播间 | 主题色 |
|---|---|---|
| A 团队 | 吹风机直播间 | 红色 `#e94560` |
| B 团队 | 水泵直播间 | 青色 `#4fbdba` |
| 其他直播间 | 直播间 3/4/5 | 灰色/备用色 |

团队按 `room_name` 自动分组，直播间名称作为团队名展示。

---

## 3. 顶部全局 KPI（8 张）

| 指标 | 字段 |
|---|---|
| 总 GMV | liveRevenue |
| 总净成交 | qianchuanNetRevenue |
| 总订单 | qianchuanTotalDealOrders |
| 总消耗 | qianchuanSpend |
| 平均净 ROI | qianchuanNetRevenueRoi |
| 总时长 | totalDurationHours |
| 主播人数 | distinctHosts |
| 团队数 | distinctRooms |

---

## 4. 每个团队展示内容

### 4.1 团队标题

`A团队 | 吹风机直播间`

### 4.2 团队汇总（6 个指标）

| 指标 | 字段 |
|---|---|
| 总 GMV | liveRevenue |
| 总净成交 | qianchuanNetRevenue |
| 总订单 | qianchuanTotalDealOrders |
| 千川消耗 | qianchuanSpend |
| 平均净 ROI | qianchuanNetRevenueRoi |
| 总时长 | totalDurationHours |

### 4.3 冠军卡（3 张）

| 冠军 | 依据 |
|---|---|
| GMV 冠军 | liveRevenue 最高 |
| ROI 冠军 | qianchuanNetRevenueRoi 最高 |
| 效率冠军 | 每小时 GMV（liveRevenue / 时长）最高 |

### 4.4 GMV 排名

按 `liveRevenue` 降序，显示：
- 名次
- 主播名
- 进度条（相对冠军）
- GMV 数值
- 净 ROI
- 状态表情（ROI >= 3 🟢，ROI >= 2 🟡，否则 🔴）

### 4.5 每小时效率排名

按 `每小时 GMV = liveRevenue / 时长` 降序，显示：
- 名次
- 主播名
- 进度条
- 每小时 GMV
- 每小时订单数
- 状态表情

### 4.6 详细数据表

列：主播、时段、时长、GMV、净成交、订单、订单人数、消耗、净 ROI、每小时 GMV、进入率、成交率、客单价

字段映射：

| 模板列 | 字段 |
|---|---|
| 主播 | hostName |
| 时段 | startMinute - endMinute 转成时间范围 |
| 时长 | durationHours |
| GMV | liveRevenue |
| 净成交 | qianchuanNetRevenue |
| 订单 | qianchuanTotalDealOrders |
| 订单人数 | dealPeople |
| 消耗 | qianchuanSpend |
| 净 ROI | qianchuanNetRevenueRoi |
| 每小时 GMV | liveRevenue / durationHours |
| 进入率 | qianchuanExposureViewRate |
| 成交率 | qianchuanViewConversionRate |
| 客单价 | liveRevenue / dealPeople |

### 4.7 行动建议

根据净 ROI 阈值生成：
- ROI >= 3：保持当前表现，可考虑延长时段或加大投放 🟢
- ROI >= 2：ROI 偏低，需优化投放策略或调整选品 🟡
- ROI < 2：ROI 偏低，需优化投放策略或调整选品 🔴

---

## 5. 底部总体摘要

与顶部全局 KPI 一致，但用 stat-item 风格展示：
- 总 GMV
- 总净成交
- 总广告消耗
- 总订单
- 总时长
- 平均净 ROI

---

## 6. 后端改动

### 6.1 `live-comparison-interpret-service.js`

`qianchuanOperator` 模板输出结构调整：

```json
{
  "template": "qianchuanOperator",
  "summary": { ... },
  "teams": [
    {
      "label": "A团队 | 吹风机直播间",
      "roomName": "吹风机直播间",
      "theme": "red",
      "summary": { ... },
      "champions": {
        "gmv": { "hostName": "...", "value": ..., "detail": "..." },
        "roi": { ... },
        "efficiency": { ... }
      },
      "gmvRank": [ ... ],
      "efficiencyRank": [ ... ],
      "detailTable": [ ... ],
      "actions": [ ... ]
    }
  ],
  "dailyTrends": [ ... ],
  "metricsSchema": { ... }
}
```

计算逻辑：
1. 按 roomName 分组
2. 每个 roomName 内按 hostName 聚合
3. 计算每个主播/团队的汇总指标
4. 在每个团队内计算冠军、排名、行动建议

### 6.2 新增派生指标

- 每小时 GMV = liveRevenue / durationHours
- 每小时订单 = qianchuanTotalDealOrders / durationHours
- 客单价 = liveRevenue / dealPeople

---

## 7. 前端改动

### 7.1 `OperatorView.jsx`

完全重写：
- 深色主题（slate 背景）
- 顶部全局 KPI Grid
- 遍历 teams 渲染团队 section
- 每个团队内：汇总、冠军卡、GMV 排名、效率排名、详细表、行动建议
- 底部总体摘要

### 7.2 新增辅助组件

- `TeamSection.jsx`
- `RankBar.jsx`
- `ChampionCard.jsx`
- `ActionItems.jsx`
- `SummarySection.jsx`

---

## 8. 测试

- 更新 `live-comparison-interpret.test.js` 中的 qianchuanOperator 测试，验证 teams/summary/champions/ranks/actions 结构
- 前端构建通过
- `npm test` 全部通过

---

## 9. 验收标准

- [ ] 运营视角显示日报模板风格
- [ ] 顶部 8 张全局 KPI 正确
- [ ] 每个直播间作为一个团队展示
- [ ] 每个团队内有冠军卡、GMV 排名、效率排名、详细表、行动建议
- [ ] 底部有总体摘要
- [ ] 日期/直播间/主播筛选联动
- [ ] `npm test` 全部通过
