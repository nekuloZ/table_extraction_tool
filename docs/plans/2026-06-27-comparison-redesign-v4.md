# 数据对比页重构设计 v4

> ⚠️ **本计划已过时（superseded）**
>
> 当前 `/live-comparison` 已实现为「直播数据 / 千川数据（实验）」数据源切换 + `CombinedComparisonView` / `QianchuanComparisonView` 双视图，与本计划中的「模块一/二/三」分段布局不同。当前架构见 `docs/modules/live-comparison.md` 和 `docs/modules/qianchuan-comparison.md`。
>
> 本文档保留仅作历史参考，不应作为实现依据。

> 版本：v4.0（已废弃）
> 日期：2026-06-27
> 状态：已过时，被当前数据源切换架构取代

---

## 1. 设计目标

老板否定了日报模板和 3 个视角切换的设计。本次重构：

- **移除** 老板 / 运营 / 主播 3 个角色视角切换
- 页面直接展示数据
- 将数据按 **来源模块** 划分：**直播数据模块** 和 **千川数据模块**
- 每个模块用**表格**表现关键指标
- 保留一个 **效率对比模块**，展示合并后的 ROI / 转化率 / 退款率等核心效率指标

---

## 2. 页面结构

```
┌─────────────────────────────────────┐
│ 数据对比                            │
├─────────────────────────────────────┤
│ 筛选栏：日期范围 | 直播间 | 主播   │ 刷新按钮
├─────────────────────────────────────┤
│ 模块一：直播数据明细                │
│ ┌─────────────────────────────────┐ │
│ │ 主播/直播间 | 场次数 | GMV | ... │ │
│ └─────────────────────────────────┘ │
├─────────────────────────────────────┤
│ 模块二：千川数据明细                │
│ ┌─────────────────────────────────┐ │
│ │ 主播/直播间 | 场次数 | 消耗 | ...│ │
│ └─────────────────────────────────┘ │
├─────────────────────────────────────┤
│ 模块三：效率对比                    │
│ ┌─────────────────────────────────┐ │
│ │ ROI | GPM | 转化率 | 退款率 ...  │ │
│ └─────────────────────────────────┘ │
└─────────────────────────────────────┘
```

---

## 3. 数据模块

### 3.1 直播数据模块

按主播 + 直播间聚合，列：

| 列 | 字段 |
|---|---|
| 主播/直播间 | label（hostName · roomName） |
| 场次数 | sheetCount |
| 直播时长 | totalDurationHours |
| GMV | liveRevenue |
| 成交人数 | dealPeople |
| 成交件数 | dealItems |
| 退款金额 | refundAmount |
| 累计观看人数 | cumulativeViewers |
| 曝光次数 | exposureCount |
| 进入率 | exposureEntryRate |
| 成交转化率 | viewConversionRate |
| 客单价 | gmvAverageOrderValue |

### 3.2 千川数据模块

按主播 + 直播间聚合，列：

| 列 | 字段 |
|---|---|
| 主播/直播间 | label |
| 场次数 | sheetCount |
| 直播时长 | totalDurationHours |
| 千川消耗 | qianchuanSpend |
| 整体成交金额 | qianchuanGmv |
| 净成交金额 | qianchuanNetRevenue |
| 整体成交订单数 | qianchuanTotalDealOrders |
| 净成交订单数 | qianchuanNetDealOrders |
| 观看人数 | qianchuanViewers |
| 曝光次数 | qianchuanExposureCount |
| 曝光观看率 | qianchuanExposureViewRate |
| 1h 退款金额 | qianchuanRefundAmount1h |
| 直播间退款金额 | qianchuanLiveRefundAmount |

### 3.3 效率对比模块

按主播 + 直播间聚合，列：

| 列 | 字段 |
|---|---|
| 主播/直播间 | label |
| 整体支付 ROI | qianchuanPaymentRoi |
| 净成交 ROI | qianchuanNetRevenueRoi |
| GPM | qianchuanGpm |
| 观看成交转化率 | qianchuanViewConversionRate |
| 商品点击率 | qianchuanProductClickRate |
| 粉丝新增率 | qianchuanFanConversionRate |
| 分享率 | qianchuanShareRate |
| 1h 退款率 | qianchuanRefundRate1h |
| 直播间退款率 | qianchuanLiveRefundRate |
| 客单价 | gmvAverageOrderValue |
| 净成交客单价 | qianchuanNetOrderAverageValue |

---

## 4. 后端改动

### 4.1 新 interpret 模板

新增模板 `moduleComparison`，输出结构：

```json
{
  "template": "moduleComparison",
  "summary": {
    "liveRevenue": ...,
    "qianchuanSpend": ...,
    "qianchuanPaymentRoi": ...,
    "qianchuanNetRevenueRoi": ...
  },
  "groups": [
    {
      "label": "主播 · 直播间",
      "roomName": "直播间",
      "hostName": "主播",
      "sheetCount": 1,
      "totalDurationHours": 2,
      "metrics": { ... }
    }
  ],
  "metricsSchema": { ... }
}
```

复用已有的 qianchuan 数据合并逻辑，按主播 + 直播间聚合。

### 4.2 `live-comparison-interpret-service.js`

- 新增 `moduleComparison` 模板配置
- 复用 `joinLiveAndQianchuanSheets`、`aggregateQianchuanGroup`、`deriveQianchuanMetrics`
- groupBy 为 hostName，当多直播间时 label 为 `hostName · roomName`

---

## 5. 前端改动

### 5.1 `App.jsx`

- 移除 `RoleTabs` 和角色状态
- 标题改为"数据对比"
- 只保留一套 params
- 调用 `loadModuleComparisonData`

### 5.2 新增 `views/ModuleComparisonView.jsx`

包含三个表格模块：
- `LiveDataModule`
- `QianchuanDataModule`
- `EfficiencyModule`

每个模块：
- 一个 `Card` 容器
- 模块标题
- `DataTable` 表格

### 5.3 删除/弃用

- `BossView.jsx`、`HostView.jsx`、`OperatorView.jsx` 不再使用（保留文件不删除，防止后续需要）
- `RoleTabs.jsx` 不再使用

---

## 6. 测试

- 新增 `moduleComparison` 模板测试
- 更新 `App.jsx` 相关测试（如果有）
- `npm test` 全部通过

---

## 7. 验收标准

- [ ] 数据对比页没有角色切换
- [ ] 页面标题为"数据对比"
- [ ] 直播数据模块表格展示完整
- [ ] 千川数据模块表格展示完整
- [ ] 效率对比模块表格展示完整
- [ ] 表格支持排序
- [ ] 筛选栏（日期/直播间/主播）正常工作
- [ ] `npm test` 全部通过
