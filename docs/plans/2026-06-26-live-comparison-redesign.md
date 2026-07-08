# /live-comparison 数据分析页重设计

> ⚠️ **本计划已过时（superseded）**
>
> 本计划提出的「老板 / 运营 / 主播」角色切换视图已被废弃。当前 `/live-comparison` 使用「直播数据 / 千川数据（实验）」数据源切换，由 `CombinedComparisonView` 和 `QianchuanComparisonView` 承载。
>
> 当前架构见 `docs/modules/live-comparison.md` 和 `docs/modules/qianchuan-comparison.md`。
>
> 本文档保留仅作历史参考，不应作为实现依据。

> 版本：v1.0（已废弃）
> 日期：2026-06-26
> 状态：已过时，角色视图设计被当前数据源切换架构取代

---

## 1. 设计目标

把 `/live-comparison` 从“对比模板生成器”改为 **“直播数据分析工作台”**。

核心原则：

- **数据分析，而非结论生成**：页面提供数据、图表和筛选工具，结论由用户自己下。
- **角色优先，而非维度优先**：顶部入口按“老板 / 运营 / 主播”划分，每个角色只看到自己最关心的分析视图。
- **所有数据来自主播数据模块**：核心业务指标来自 `live_data_sheets`，排班接口（`/api/schedules/rooms`、`/api/schedules/streamers`）仅用于下拉框标签。

---

## 2. 总体信息架构

```
/live-comparison
├── 顶部全局栏
│   ├── 角色切换：[老板] [运营] [主播]
│   ├── 日期 / 日期范围选择
│   ├── 直播间筛选（老板/运营可选，主播默认全部）
│   ├── 主播筛选（运营可选，主播视角必填）
│   └── 刷新按钮
├── 角色视图区
│   ├── 老板视图：经营概览
│   ├── 运营视图：效率诊断
│   └── 主播视图：个人数据中心
└── 图表/表格联动区
    └── 同一角色内的所有图表随筛选条件联动更新
```

---

## 3. 角色视图详细设计

### 3.1 老板视角：经营概览

**核心问题**：昨天/这段时间整体做得怎么样？谁贡献最大？哪个直播间更好？

#### 默认参数

- 模板：`daily`
- 日期：昨天（T-1）
- 直播间：不指定，聚合全部直播间
- 分组：按主播名聚合（跨直播间同名主播合并）

#### 页面内容

| 区域 | 内容 | 数据来源 |
|---|---|---|
| KPI 卡 | 总 GMV、净成交、消耗、净成交 ROI、支付 ROI | interpret `summary` |
| 环比提示 | 与前一天对比的增减额（可选，首期可不做） | 多调一次 interpret |
| 柱状图 1 | 各直播间净成交对比 | 按 `roomName` 对 groups 二次聚合 |
| 柱状图 2 | Top 主播净成交排名 | interpret `groups` |
| 转化漏斗 | 曝光 → 观看 → 成交 → 净成交 | interpret `groups` 汇总 |
| 排名表 | 主播按净成交降序，列：净成交、ROI、退款率、成交人数 | interpret `groups` |

#### 筛选条件

- 业务日期（单选，默认昨天）
- 直播间（可选，默认“全部直播间”）

---

### 3.2 运营视角：效率诊断

**核心问题**：哪个主播效率高？哪个环节流失大？异常点在哪？

#### 默认参数

- 模板：`hostRace`
- 日期范围：近 7 天
- 直播间：不指定，全部直播间
- 分组：按主播名聚合

#### 页面内容

| 区域 | 内容 | 数据来源 |
|---|---|---|
| 可排序数据表 | 主播 × 净成交 / 消耗 / ROI / 退款率 / 千次观看成交 / 曝光进入率 / 客单价 | interpret `groups` |
| 散点图 | ROI vs 消耗，点大小 = 净成交，颜色 = 直播间 | interpret `groups` |
| 雷达图 | 最多 5 个主播的能力矩阵对比 | interpret `groups`（勾选） |
| 转化漏斗 | 整体或勾选主播的漏斗 | interpret `groups` |
| 时段热力图（二期） | 主播 × 时段的每小时净成交 | 需要 `durationHours` 修通后启用 |

#### 筛选条件

- 开始日期 / 结束日期
- 直播间（可选）
- 主播（可选，用于漏斗/雷达聚焦）

---

### 3.3 主播视角：个人数据中心

**核心问题**：我表现得怎么样？大号和小号哪个更适合我？最近有没有进步？

#### 默认参数

- 主播名：必填（未登录时默认第一个主播）
- 日期范围：近 7 天

#### 页面内容

| 区域 | 内容 | 数据来源 |
|---|---|---|
| 我的 KPI 卡 | 净成交、ROI、退款率、客单价，旁边显示组内平均 | `accountRace` / `hostRace` groups |
| 账号对比条形图 | 该主播下 大号 vs 小号 的净成交 / ROI / 客单价 | `accountRace` |
| 趋势折线图 | 近 7 天该主播的净成交 / ROI / 退款率走势 | 连续调用 7 次 `daily` + `hostName` |
| 场次明细表 | 该主播每场数据：日期、直播间、账号、GMV、净成交、ROI、时长 | `live-data-sheets?date=...` 逐日拉取 |

#### 筛选条件

- 主播名（必填）
- 开始日期 / 结束日期
- 账号（可选）

---

## 4. 交互原则

1. **无系统结论**：顶部不放“冠军是谁”“谁拖后腿”等 AI 总结，只放客观筛选范围说明。
2. **筛选即分析**：所有图表/表格随筛选条件联动刷新。
3. **可排序、可下钻**：表格所有指标列可排序；图表 hover 显示精确值。
4. **缺失数据不画错图**：如果某指标在当前筛选下为空，对应图表显示空状态，而不是 0 或错误图形。
5. **移动端适配**：表格横向滚动，图表默认单列堆叠。

---

## 5. 后端依赖与调整

### 5.1 现有能力已足够

- `POST /api/live-comparison/interpret`：支持 `daily` / `hostRace` / `accountRace` / `weekOverWeek`。
- `GET /api/schedules/rooms` / `/api/schedules/streamers`：下拉框选项。
- `GET /api/live-data-sheets?date=...`：主播视角场次明细。

### 5.2 需要的小调整

| 调整 | 原因 | 影响范围 |
|---|---|---|
| `daily` 模板允许 `roomName` 为空 | 老板视图需要聚合全部直播间 | `live-comparison-interpret-service.js` 的 `filterSheets` 已支持空值，只需前端不传 |
| `daily` 模板支持 `hostName` 过滤 | 主播视角趋势图需要按主播逐日查询 | `filterSheets` 已支持，只需前端传入 |
| 主播视角趋势图 | 需要按日期聚合， interpret 目前无 `groupBy: date` | 前端循环调用 7 次 `daily` 模板，自行聚合 |

### 5.3 不修改后端数据

- 退款率、曝光进入率、时长字段经核对口径正确，无需修复。

---

## 6. 前端改动范围

### 6.1 文件清单

| 文件 | 改动说明 |
|---|---|
| `comparison.html` | 替换模板 tab 为角色 tab；按角色划分内容区块；新增老板/主播专属图表容器 |
| `public/comparison.js` | 重写状态管理：角色驱动；新增各角色渲染函数；新增柱状图、趋势折线图 |
| `public/comparison.css` | 调整角色 tab 样式、KPI 卡布局、新增图表容器尺寸 |
| `test/comparison-frontend-contract.test.js` | 更新契约测试：角色入口、老板/运营/主播三个视图容器、数据表 |

### 6.2 状态设计

```javascript
const state = {
  role: "boss", // boss | operator | host
  params: {
    boss: { date: "2026-06-25", roomName: "" },
    operator: { startDate: "...", endDate: "...", roomName: "", hostName: "" },
    host: { hostName: "", startDate: "...", endDate: "...", accountName: "" },
  },
  data: {},
  scheduleOptions: { rooms: [], streamers: [] },
};
```

### 6.3 渲染函数

- `renderBossView()`
- `renderOperatorView()`
- `renderHostView()`

每个函数内部调用通用子函数：`renderKpiCards`、`renderBarChart`、`renderLineChart`、`renderDataTable`、`renderFunnelChart`、`renderRadarChart`、`renderScatterChart`。

---

## 7. 实施顺序

1. **HTML + CSS**：搭新骨架，角色 tab、视图容器。
2. **JS 状态与角色切换**：切角色时保留各自筛选参数。
3. **老板视图**：KPI 卡 + 直播间/主播柱状图 + 漏斗 + 排名表。
4. **运营视图**：可排序数据表 + 散点 + 雷达 + 漏斗。
5. **主播视图**：账号条形图 + 趋势折线图 + 明细表。
6. **测试 + 部署**。

---

## 8. 不在本次范围

- AI 自动生成结论句。
- PNG 导出 / 飞书推送。
- 实时直播中数据。
- 运营人员 / 产品维度的交叉分析。
- 时段热力图（等时长字段在更多场景验证后再加）。

---

## 9. 验收标准

- [ ] 打开 `/live-comparison` 默认显示老板视角，能看到昨日总 GMV、净成交、消耗、ROI。
- [ ] 切换到运营视角，能看到主播数据表、散点图、雷达图、漏斗图。
- [ ] 切换到主播视角，选择主播后能看到账号对比条形图和近 7 天趋势折线图。
- [ ] 所有角色切换不丢失各自的筛选条件。
- [ ] 所有图表 hover 显示精确值，表格列可排序。
- [ ] `npm test` 全部通过。
