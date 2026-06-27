# 千川数据运营视角设计

> 版本：v2.0
> 日期：2026-06-27
> 状态：实施中

---

## 1. 设计目标

在现有 `/live-comparison` 页面的「运营」角色下，重新设计内容：

- 从原来的直播数据效率诊断，切换为 **直播数据 + 千川数据合并诊断**
- 帮助运营回答：钱花了多少、ROI 怎么样、哪个主播效率高、售后风险大不大、流量质量如何
- 保持老板 / 主播两个角色视图不变

---

## 2. 运营视角看哪些指标

按运营日常关注点，归纳为五类：

| 关注点 | 指标 | 数据来源 |
|---|---|---|
| 钱花得值不值 | 千川整体消耗、整体支付 ROI、净成交 ROI | qianchuan_data_sheets |
| 成交规模 | 直播 GMV、千川整体成交金额、净成交金额、成交人数、净成交订单数、整体成交订单数 | live + qianchuan |
| 成交效率 | GPM、观看成交转化率、曝光观看率 | qianchuan_data_sheets |
| 流量质量 | 直播间观看人数、曝光次数、平均停留时长、新增粉丝、评论数、分享数 | qianchuan_data_sheets |
| 售后风险 | 1 小时内退款率、直播间退款率、1h 退款金额、直播间退款金额 | qianchuan_data_sheets |

---

## 3. 数据关联与分组

**关联方式**

直播数据单和千川数据单都通过 `schedule_entry_id`（排班 ID）一对一关联：

```
schedule_entry
  ├── live_data_sheet
  └── qianchuan_data_sheet
```

只使用状态为 `completed` 的数据单。

**分组维度**

默认按 **主播** 聚合。同一主播多场直播的直播数据和千川数据汇总到一行。当筛选"全部直播间"且涉及多个直播间时，按 **主播 · 直播间** 聚合，避免不同直播间数据混在一起。

**可加指标**

| 指标 | 来源表 | 字段 |
|---|---|---|
| GMV | live_data_sheets | liveRevenue |
| 成交人数 | live_data_sheets | dealPeople |
| 成交件数 | live_data_sheets | dealItems |
| 千川消耗 | qianchuan_data_sheets | qianchuanSpend |
| 千川整体成交金额 | qianchuan_data_sheets | qianchuanGmv |
| 千川净成交金额 | qianchuan_data_sheets | qianchuanNetRevenue |
| 用户实际支付金额 | qianchuan_data_sheets | qianchuanTotalPaidAmount |
| 用户实际支付净成交金额 | qianchuan_data_sheets | qianchuanNetPaidAmount |
| 净成交订单数 | qianchuan_data_sheets | qianchuanNetDealOrders |
| 整体成交订单数 | qianchuan_data_sheets | qianchuanTotalDealOrders |
| 1h 退款金额 | qianchuan_data_sheets | qianchuanRefundAmount1h |
| 直播间退款金额 | qianchuan_data_sheets | qianchuanLiveRefundAmount |
| 直播间整体观看人数 | qianchuan_data_sheets | qianchuanViewers |
| 直播间整体曝光次数 | qianchuan_data_sheets | qianchuanExposureCount |
| 直播间商品曝光次数 | qianchuan_data_sheets | qianchuanProductExposure |
| 直播间商品点击次数 | qianchuan_data_sheets | qianchuanProductClicks |
| 直播间整体新增粉丝数 | qianchuan_data_sheets | qianchuanNewFans |
| 直播间评论次数 | qianchuan_data_sheets | qianchuanComments |
| 分享次数 | qianchuan_data_sheets | qianchuanShares |
| 打赏次数 | qianchuan_data_sheets | qianchuanTips |
| 智能优惠券金额 | qianchuan_data_sheets | qianchuanCouponAmount |
| 电商平台补贴金额 | qianchuan_data_sheets | qianchuanPlatformSubsidy |
| 未完结预售订单预估金额 | qianchuan_data_sheets | qianchuanPreSaleEstimate |

**派生指标**

| 指标 | 公式 |
|---|---|
| 整体支付 ROI | GMV / 千川消耗 |
| 净成交 ROI | 净成交金额 / 千川消耗 |
| GPM | GMV / 观看人数 × 1000 |
| 1h 退款率 | 1h 退款金额 / GMV × 100% |
| 直播间退款率 | 直播间退款金额 / 千川整体成交金额 × 100% |
| 曝光观看率 | 观看人数 / 曝光次数 × 100% |
| 观看成交转化率 | 成交人数 / 观看人数 × 100% |
| 商品点击率 | 商品点击次数 / 商品曝光次数 × 100% |
| 粉丝新增率 | 新增粉丝数 / 观看人数 × 100% |
| 分享率 | 分享次数 / 观看人数 × 100% |
| 客单价 | GMV / 成交人数 |
| 净成交客单价 | 净成交金额 / 净成交订单数 |

---

## 4. 页面布局

顶部全局栏保留现有设计：

- 角色切换：[老板] [运营] [主播]
- 日期范围选择：近 7 天 / 近 14 天 / 自定义
- 直播间筛选（默认全部）
- 主播筛选（默认全部）
- 刷新按钮

**运营视图内容区：**

1. **KPI 卡（顶部 8 张，分两行）**
   - 第一行：总 GMV、总千川消耗、整体支付 ROI、净成交 ROI
   - 第二行：总观看人数、总曝光次数、平均 1h 退款率、平均直播间退款率

2. **主播效率明细（中间主体）**
   - 14 列，按模块组织，表格可横向滚动：
     - 基础：主播、场次数
     - 成交：GMV、净成交金额、整体成交金额、成交人数
     - 效率：千川消耗、整体支付 ROI、净成交 ROI、GPM
     - 流量：观看人数、曝光次数、曝光观看率、观看成交转化率
     - 售后：1h 退款率、直播间退款率

3. **趋势图（底部，3 张）**
   - 成交与效率：GMV、千川消耗、整体支付 ROI（双 Y 轴）
   - 流量质量：观看人数、曝光次数、曝光观看率
   - 售后风险：1h 退款率、直播间退款率

---

## 5. 交互设计

- 角色切换到「运营」时，调用 `qianchuanOperator` 模板并渲染新视图
- 切换日期范围、直播间、主播时，KPI 卡、主播表、趋势图同时刷新
- 主播表默认按整体支付 ROI 降序排列
- 所有数值列可点击表头排序
- 所有图表 hover 显示精确值

---

## 6. 后端 API 设计

复用现有接口：`POST /api/live-comparison/interpret`

```json
{
  "template": "qianchuanOperator",
  "params": {
    "startDate": "2026-06-20",
    "endDate": "2026-06-27",
    "roomName": "",
    "hostName": ""
  },
  "audience": "operator"
}
```

返回：

```json
{
  "template": "qianchuanOperator",
  "summary": { ... },
  "groups": [ ... ],
  "dailyTrends": [ ... ],
  "metricsSchema": { ... }
}
```

---

## 7. 改动范围

| 文件 | 改动说明 |
|---|---|
| `src/domain/comparison-metric-schema.js` | 扩展千川可加指标、派生指标元数据 |
| `src/services/live-comparison-interpret-service.js` | 扩展 `qianchuanOperator` 指标聚合与派生计算 |
| `frontend/dashboard/src/comparison/views/OperatorView.jsx` | 扩展 KPI 卡、表格列、趋势图 |
| `test/live-comparison-interpret.test.js` | 更新/新增指标契约测试 |

---

## 8. 不在本次范围

- 直播间 / 账号作为聚合维度切换
- 老板 / 主播角色内容调整
- PNG 导出 / 飞书推送
- 实时直播中数据
- AI 自动生成结论句
- 点击主播行展开场次明细

---

## 9. 验收标准

- [ ] 切换到运营视角，默认显示近 7 天数据
- [ ] 顶部 8 张 KPI 卡正确汇总
- [ ] 主播对比表显示 14 列核心运营指标
- [ ] 表格列可排序
- [ ] 3 张趋势图随筛选条件联动
- [ ] `npm test` 全部通过
