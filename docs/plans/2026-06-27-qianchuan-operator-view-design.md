# 千川数据运营视角设计

> 版本：v1.0
> 日期：2026-06-27
> 状态：设计确认，待实施

---

## 1. 设计目标

在现有 `/live-comparison` 页面的「运营」角色下，重新设计内容：

- 从原来的直播数据效率诊断，切换为 **直播数据 + 千川数据合并诊断**
- 帮助运营回答：钱花了多少、ROI 怎么样、哪个主播效率高、售后风险大不大
- 保持老板 / 主播两个角色视图不变

---

## 2. 运营视角看哪些指标

按运营日常关注点，归纳为四类：

| 关注点 | 指标 | 数据来源 |
|---|---|---|
| 钱花得值不值 | 千川整体消耗、整体支付 ROI、净成交 ROI、千川净成交金额 | qianchuan_data_sheets |
| 成交规模和效率 | 直播 GMV、净成交订单数、GPM、观看成交转化率 | live_data_sheets + qianchuan_data_sheets |
| 流量质量 | 直播间观看人数、曝光次数、曝光观看率、平均停留时长 | qianchuan_data_sheets |
| 售后风险 | 1 小时内退款率、直播间退款率、退款金额 | qianchuan_data_sheets |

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

默认按 **主播** 聚合。同一主播多场直播的直播数据和千川数据汇总到一行。

**可加指标**

| 指标 | 来源表 | 字段 |
|---|---|---|
| GMV | live_data_sheets | liveRevenue |
| 成交人数 | live_data_sheets | dealPeople |
| 千川消耗 | qianchuan_data_sheets | qianchuanSpend |
| 千川净成交 | qianchuan_data_sheets | qianchuanNetRevenue |
| 净成交订单数 | qianchuan_data_sheets | qianchuanNetDealOrders |
| 1h 退款金额 | qianchuan_data_sheets | qianchuanRefundAmount1h |
| 观看人数 | qianchuan_data_sheets | qianchuanViewers |
| 曝光次数 | qianchuan_data_sheets | qianchuanExposureCount |

**派生指标**

- 整体支付 ROI = GMV / 千川消耗
- 净成交 ROI = 千川净成交 / 千川消耗
- GPM = GMV / 观看人数 × 1000
- 1h 退款率 = 1h 退款金额 / GMV

---

## 4. 页面布局

顶部全局栏保留现有设计：

- 角色切换：[老板] [运营] [主播]
- 日期范围选择：近 7 天 / 近 14 天 / 自定义
- 直播间筛选（多选，默认全部）
- 账号筛选（大号 / 小号 / 全部）
- 刷新按钮

**运营视图内容区：**

1. **KPI 卡（顶部 4 张）**
   - 总 GMV
   - 总千川消耗
   - 整体支付 ROI
   - 平均 1h 退款率

2. **主播对比表（中间主体）**
   - 列：主播、场次数、GMV、千川消耗、整体支付 ROI、净成交 ROI、GPM、1h 退款率、观看人数
   - 所有数值列可点击表头排序
   - 点击某行展开该主播的场次明细

3. **趋势图（底部）**
   - 双 Y 轴折线图：左轴 GMV / 消耗，右轴 ROI
   - X 轴为日期，每天一个点
   - 随顶部筛选联动

---

## 5. 交互设计

- 角色切换到「运营」时，调用新的 interpret 模板并渲染新视图
- 切换日期范围、直播间、账号时，KPI 卡、主播表、趋势图同时刷新
- 主播表默认按 GMV 降序排列
- 点击主播行，下方或右侧展开场次明细：日期、直播间、账号、GMV、消耗、ROI、退款率
- 所有图表 hover 显示精确值

---

## 6. 后端 API 设计

**复用现有接口**：`POST /api/live-comparison/interpret`

新增一个模板：

```json
{
  "template": "qianchuanOperator",
  "params": {
    "startDate": "2026-06-20",
    "endDate": "2026-06-27",
    "roomNames": [],
    "accountNames": []
  },
  "audience": "operator"
}
```

**处理流程**

1. 按日期范围查出所有排班
2. 用排班 ID 分别拉取 `live_data_sheets` 和 `qianchuan_data_sheets`
3. 过滤掉非 `completed` 状态的数据单
4. 按 `hostName` 分组聚合可加指标
5. 计算派生指标
6. 输出 `summary`、`groups`、`dailyTrends`

**返回结构**

```json
{
  "template": "qianchuanOperator",
  "summary": {
    "gmv": 123456,
    "qianchuanSpend": 20000,
    "paymentRoi": 6.17,
    "refundRate": 5.2
  },
  "groups": [
    {
      "hostName": "小颖",
      "sessions": 3,
      "gmv": 50000,
      "qianchuanSpend": 8000,
      "qianchuanNetRevenue": 42000,
      "paymentRoi": 6.25,
      "netRevenueRoi": 5.25,
      "gpm": 1250,
      "refundRate": 4.8,
      "viewers": 4000
    }
  ],
  "dailyTrends": [
    {
      "date": "2026-06-20",
      "gmv": 15000,
      "qianchuanSpend": 3000,
      "paymentRoi": 5.0
    }
  ],
  "metadata": {
    "metricKeys": [...]
  }
}
```

---

## 7. 前端改动范围

| 文件 | 改动说明 |
|---|---|
| `comparison.html` | 运营视图增加 KPI 卡、主播表、趋势图容器 |
| `public/comparison.js` | 新增 `renderQianchuanOperatorView()`；角色为 operator 时调用 `qianchuanOperator` 模板 |
| `public/comparison.css` | KPI 卡网格、表格高亮、趋势图容器 |
| `src/services/live-comparison-interpret-service.js` | 新增 `qianchuanOperator` 模板处理逻辑 |
| `src/domain/comparison-metric-schema.js` | 补充千川相关可加指标和元数据 |
| `src/db/index.js` | 按需增加按日期范围查询千川数据单的方法 |
| 测试文件 | 更新 comparison 契约测试，新增 `qianchuanOperator` 模板测试 |

---

## 8. 实施顺序

1. 后端：`comparison-metric-schema.js` 补充千川指标
2. 后端：`live-comparison-interpret-service.js` 实现 `qianchuanOperator` 模板
3. 后端：新增路由和测试
4. 前端：`comparison.html` + `comparison.css` 增加运营视图骨架
5. 前端：`comparison.js` 实现运营视图渲染、排序、下钻
6. 端到端测试 + 部署

---

## 9. 不在本次范围

- 直播间 / 账号作为聚合维度切换
- 老板 / 主播角色内容调整
- PNG 导出 / 飞书推送
- 实时直播中数据
- AI 自动生成结论句

---

## 10. 验收标准

- [ ] 切换到运营视角，默认显示近 7 天数据
- [ ] 顶部 KPI 卡显示总 GMV、总消耗、整体支付 ROI、平均退款率
- [ ] 主播对比表正确聚合直播和千川数据
- [ ] 表格列可排序，点击主播可展开场次明细
- [ ] 趋势图随筛选条件联动
- [ ] `npm test` 全部通过
