# 直播数据对比模块设计

> ⚠️ **本计划已过时（superseded）**
>
> 本计划描述的「运营日报生成器」和「模板选择器 + 参数表单 + 生成日报图/发送到飞书」的交互路径已不存在。当前 `/live-comparison` 是固定入口的数据对比工作台，采用「直播数据 / 千川数据（实验）」数据源切换。
>
> 当前架构见 `docs/modules/live-comparison.md` 和 `docs/modules/qianchuan-comparison.md`。
>
> 本文档保留仅作历史参考，不应作为实现依据。

> 最后更新：2026-06-25（已废弃）
> 状态：已过时，被当前数据对比工作台取代

## 背景

直播数据单已经能够按场次录入和确认。下一步需要把单场数据升级为**可控制变量的对比分析能力**，让运营可以快速回答：

- 同直播间不同主播，谁转化更好？
- 同主播不同账号，大号和小号效率差多少？
- 本周同一主播同一直播间，比上周同天有没有进步？

## 定位

新增独立页面 `/live-comparison`，作为**运营日报生成器**。用户选择模板、填入参数，系统自动拉出对比组，生成可直接截图或发送到飞书的图表。

## 入口

左侧导航在"直播数据"旁新增"数据对比"入口。

## 日期策略

- 日报模板默认展示**前一天（T-1）**数据，不展示当天。
- 例如今天 2026-06-25，打开日报时默认日期为 2026-06-24。
- 用户可手动切换到更早日期；选择今天时给出提示："日报通常用于查看已归档的前一日数据"。

## 信息架构（三层）

```
/live-comparison
├── 顶部工具栏
│   ├── 模板选择器（日报 / 主播赛道 / 账号赛道 / 周环比）
│   ├── 参数表单（根据模板动态变化）
│   └── 操作按钮（刷新 / 生成日报图 / 发送到飞书）
├── 总览层（仅日报模板显示）
│   └── 4 大 KPI 指标卡 + 一句话洞察
├── 排名层
│   └── 主播卡片列表，按净成交排序，红黄绿标识
├── 诊断层（2×2 图表区）
│   ├── 漏斗图
│   ├── 雷达图
│   ├── 散点图：ROI vs 消耗
│   └── 偏差图（累计曲线 / 每小时均值）
└── 洞察摘要
```

| 层级 | 作用 | 受众 |
|---|---|---|
| 总览层 | 昨日总 GMV、净成交、消耗、整体 ROI + 一句话结论 | 老板 |
| 排名层 | 主播卡片按净成交排序，带红黄绿标识 | 老板 / 运营 |
| 诊断层 | 漏斗、雷达、散点、偏差图 2×2 | 运营 / 培训 / 复盘 |

## 模板定义

每个模板用 JSON 配置描述，前端动态渲染参数表单。

### A. 日报

- **维度**：同一天，同一个直播间（= 同品），不同主播
- **参数**：业务日期（默认昨天）、直播间、账号（可选）
- **分组**：按主播名分组
- **排序**：按净成交 `netRevenue` 降序
- **显示总览层**：是

### B. 主播赛道

- **维度**：同直播间 + 同时段 + 同产品，不同主播
- **参数**：日期范围、直播间、时段、账号
- **分组**：按主播名分组
- **排序**：按净成交 ROI `netRevenueRoi` 降序
- **显示总览层**：否

### D. 账号赛道

- **维度**：同主播 + 同产品，大号 vs 小号
- **参数**：日期范围、主播、产品
- **分组**：按账号分组
- **排序**：按净成交 ROI `netRevenueRoi` 降序
- **显示总览层**：否

### E. 周环比

- **维度**：同一直播间 + 同一主播，本周 vs 上周同天
- **参数**：本周日期、直播间、主播
- **分组**：按周分组（本周 / 上周）
- **排序**：按开始时间 `startMinute`
- **显示总览层**：否

### 模板配置示例

```json
{
  "id": "daily",
  "name": "日报",
  "params": [
    { "id": "date", "type": "date", "label": "业务日期", "required": true },
    { "id": "roomName", "type": "select", "label": "直播间", "required": true },
    { "id": "accountName", "type": "select", "label": "账号", "required": false }
  ],
  "groupBy": "hostName",
  "sortBy": "netRevenue",
  "showTotalCard": true
}
```

## 数据流

1. 用户在参数表单选择日期、直播间等。
2. 前端调用现有接口 `/api/live-data-sheets?date=YYYY-MM-DD` 拉取当天数据单。
3. 前端按模板规则筛选、分组、排序。
4. 每组数据渲染成一条对比记录。

如果后续需要跨日期聚合或大量数据，再新增后端接口：

```http
POST /api/live-comparison/query
{
  "template": "daily",
  "params": { "date": "2026-06-24", "roomName": "吹风机直播间" }
}
```

## 参数联动

- 选择日期后，刷新可选直播间列表。
- 选择直播间后，刷新可选主播、账号、产品列表。
- 切换模板后，清空参数并重新渲染表单。

## 总览层（日报总数值指标卡）

日报模板下，在排名层上方展示昨日合计：

| 指标 | 字段 | 计算方式 |
|---|---|---|
| 昨日总 GMV | `liveRevenue` | 所有对比场次直播间成交金额求和 |
| 昨日净成交 | `netRevenue` | 净成交金额求和 |
| 昨日消耗 | `qianchuanSpend` | 千川消耗求和 |
| 整体 ROI | `netRevenueRoi` | 净成交 / 消耗 |

下方用一句话洞察总结昨日核心结论（净成交冠军、ROI 冠军、退款风险等）。

## 排名层（主播卡片）

按 `netRevenue` 降序排列，每个主播一张卡片，展示：

| 指标 | 字段 |
|---|---|
| 净成交 | `netRevenue` |
| 消耗 | `qianchuanSpend` |
| 净成交 ROI | `netRevenueRoi` |
| 退款率 | `returnRate` |
| 成交人数 | `dealPeople` |
| 客单价 | `averageOrderValue` |

### 红黄绿标识规则（阈值待定）

卡片中 `netRevenueRoi` 和 `returnRate` 需要根据阈值标色，具体阈值后续配置：

| 维度 | 绿色 | 黄色 | 红色 |
|---|---|---|---|
| 净成交 ROI | 高于目标 ROI | 接近目标 ROI | 低于目标 ROI |
| 退款率 | 低于均值 | 接近均值 | 高于均值 |

> **待配置项**：目标 ROI、退款率警戒线、黄色区间宽度。

前三名额外展示金银铜排名徽章。

## 诊断层（2×2 图表区）

| 位置 | 图表 | 指标 | 用途 |
|---|---|---|---|
| 左上 | 漏斗图 | 曝光次数 → 累计观看人数 → 成交人数 → 净成交金额 | 定位哪个环节流失最大 |
| 右上 | 雷达图 | 每小时曝光、观看-成交率、客单价、净成交 ROI、直播时长 | 单主播综合能力画像 |
| 左下 | 散点图 | 横轴消耗 `qianchuanSpend`，纵轴净成交 ROI `netRevenueRoi` | 识别钱花得值不值 |
| 右下 | 偏差图 | 累计 GMV / 消耗曲线 或 每小时均值对比 | 看直播节奏与效率 |

### 1. 漏斗图

- 环节：`exposureCount` → `cumulativeViewers` → `dealPeople` → `netRevenue`
- 取各主播汇总值后换算为环节转化率展示
- 可切换查看不同主播

### 2. 雷达图

五个维度：

- 流量能力：`hourlyExposure`
- 转化能力：`viewConversionRate`
- 变现能力：`averageOrderValue`
- 投放效率：`netRevenueRoi`
- 续航时长：`durationHours`

仅展示净成交 Top 5 主播，避免线条过多。

### 3. 散点图：ROI vs 消耗

- X 轴：千川消耗
- Y 轴：净成交 ROI
- 每个点代表一个主播
- 参考线：平均 ROI 横线、平均消耗竖线
- 目的：识别"高消耗低回报"和"低消耗高回报"的主播

### 4. 偏差图（累计曲线 / 每小时均值）

由于当前数据结构**没有真正的每小时原始快照**，偏差图只能基于现有数据做两种呈现：

**方案 A：累计 GMV / 消耗曲线**
- 每条线代表一个主播
- X 轴：直播开始后的分钟数（0-120）
- Y 轴：累计 GMV 或累计消耗
- GMV 实线、消耗虚线
- 反映整场直播的节奏

**方案 B：每小时均值对比**
- 用 `hourlyGmv`、`hourlyNetRevenue`、`hourlySpend` 等折算指标
- 对比不同主播的平均每小时效率

> **约束说明**：要做真正的"每小时波动"（例如发现第 2 小时掉链子），需要每小时采集一次数据。当前表结构和 OCR 流程不支持，后续如需实现，需新增数据采集方案。

## 洞察摘要

自动生成 3-5 条文字结论，规则示例：

- 冠军项：某主播在净成交 / ROI / 曝光进入率上排第一。
- 异常波动：某项指标比组内平均值高出或低于 30% 以上。
- 效率对比：消耗最高但 ROI 最低的主播。
- 退款风险：退款率超过警戒线的组。
- 时长修正：某主播时长明显短于其他时提示。

示例：

> - 刘洋净成交最高（¥18,420），但消耗也最高（¥3,100）。
> - kimi 的 ROI 最高（6.8），消耗仅为平均值的 60%。
> - 曾广钰曝光进入率最低（12.5%），比平均值低 35%。

## 异常高亮

排名层主播卡片中，用颜色标记相对平均值的位置：

- 绿色：高于平均值 10% 以上
- 红色：低于平均值 10% 以上
- 灰色：接近平均值

阈值后续统一配置。

## 截图与飞书推送

### 生成日报图

点击"生成日报图"按钮，后端执行：

1. 用无头浏览器渲染只读对比视图 `/live-comparison/render?template=...&params=...`
2. 截图指定 DOM 区域，生成 PNG
3. 返回图片 URL

### 发送到飞书

通过 `lark-im` skill 发送：

```javascript
await larkIm.sendMessage({
  chatId: "oc_xxx",
  content: {
    image: imagePath,
    text: "2026-06-24 吹风机直播间日报"
  }
});
```

前端选择接收目标时，从 `lark-im` 拉取最近聊天列表（群 / 个人）。后端保存 `chat_id` 或 `user_id`。

### API 设计

```http
POST /api/live-comparison/share
{
  "template": "daily",
  "params": { "date": "2026-06-24", "roomName": "吹风机直播间" },
  "target": { "type": "feishu", "chatId": "oc_xxx" }
}
```

## 字段口径

日报涉及的主播/场次数据来自 `live_data_sheets` 及其关联的 `snapshots`，指标定义见 `src/domain/metric-definitions.js`。

### 可直接用于日报的核心字段

| key | 中文名 | 说明 |
|---|---|---|
| `liveRevenue` | 直播间成交金额 | OCR 识别，即 GMV |
| `netRevenue` | 净成交金额 | 目前需人工填写 |
| `qianchuanSpend` | 千川消耗 | OCR 识别 |
| `dealPeople` | 成交人数 | OCR 识别 |
| `dealItems` | 成交件数 | OCR 识别 |
| `refundAmount` | 退款金额 | OCR 识别 |
| `cumulativeViewers` | 累计观看人数 | OCR 识别 |
| `exposureCount` | 曝光次数 | OCR 识别 |

### 计算字段

| key | 中文名 | 计算方式 |
|---|---|---|
| `netRevenueRoi` | 净成交 ROI | `netRevenue / qianchuanSpend` |
| `returnRate` | 退款率 | `refundAmount / liveRevenue * 100` |
| `averageOrderValue` | 客单价 | `liveRevenue / dealPeople` |
| `viewConversionRate` | 观看-成交率 | `dealPeople / cumulativeViewers * 100` |
| `exposureEntryRate` | 曝光进入率 | `cumulativeViewers / exposureCount * 100` |
| `hourlyNetRevenue` | 每小时净成交 | `netRevenue / durationHours` |
| `hourlySpend` | 每小时消耗 | `qianchuanSpend / durationHours` |
| `hourlyExposure` | 每小时曝光 | `exposureCount / durationHours` |

## 实现约束

1. **日期只到 T-1**：日报默认日期为昨天，不展示当天未完结数据。
2. **净成交金额依赖人工填写**：如果某场次未填写 `netRevenue`，该场次不参与排名和总览计算，并在页面上提示。
3. **阈值后续配置**：红黄绿规则的目标 ROI、退款率警戒线等先以占位逻辑实现（例如高于均值 10% 标绿）。
4. **偏差图无真实每小时数据**：只能用累计曲线或折算后的小时均值，不能展示"第 2 小时掉链子"这种真实波动。

## 实现阶段

### 第一阶段：总览层 + 排名层

- 新增 `/live-comparison` 页面和左侧导航
- 实现模板选择器和参数表单
- 日报模板默认日期为 T-1
- 复用 `/api/live-data-sheets` 拉取数据
- 实现总览层 4 大 KPI 指标卡
- 实现排名层主播卡片（按净成交降序，金银铜徽章）
- 异常高亮占位逻辑（高于均值 10% 绿 / 低于均值 10% 红）

### 第二阶段：诊断层图表

- 漏斗图：曝光 → 观看 → 成交 → 净成交
- 雷达图：综合能力画像（Top 5）
- 散点图：ROI vs 消耗
- 偏差图：累计 GMV / 消耗曲线 + 每小时均值切换

### 第三阶段：洞察与导出

- 洞察摘要自动生成
- 生成 PNG 截图
- 接入飞书推送
- 阈值配置化（目标 ROI、退款率警戒线等）

## 相关文件

- `public/comparison.html`
- `public/comparison.js`
- `public/comparison.css`
- `src/routes/live-comparison.js`
- `src/services/live-comparison-service.js`
- `src/domain/metric-definitions.js`
- `src/domain/live-data-sheet-metrics.js`
- `docs/plans/2026-06-24-live-comparison-design.md`

---

# 补充设计（2026-06-26）：角色与模板绑定 + 数据可视化完整度

## 设计方向调整

1. **AI 可读性走后端接口**：前端不再做 PNG 截图，也不再内嵌 AI 可读摘要区。外部 AI 直接调用 `POST /api/live-comparison/interpret` 获取结构化数据。
2. **PNG 导出不再实现**：分享的职责交给 AI，AI 拿到 interpret 数据后可自行生成分享文案/图表。
3. **角色与模板绑定**：每个模板主要服务一个角色，但其他角色也可切换查看。

## 角色与模板绑定

| 模板 | 主要角色 | 首屏信息架构 | 次要辅助内容 |
|---|---|---|---|
| **日报（daily）** | 老板 | 4 大 KPI 卡 → 主播排名表 | 漏斗图 + 节奏图 |
| **主播赛道（hostRace）** | 运营 | 异常清单/数据表格 → 散点图 + 雷达图 | 时段效率热力图 |
| **账号赛道（accountRace）** | 老板 + 主播 | 账号对比表 | 大小号效率差异条形图 |
| **周环比（weekOverWeek）** | 主播 + 运营 | 本周 vs 上周同主播数据表 | 趋势 mini 折线图 |

### 老板视角（日报）

**核心问题**：昨天整体做得怎么样？谁贡献最大？谁拖后腿？

**首屏布局：**
1. 顶部工具栏：日期选择、直播间选择、刷新
2. 4 大 KPI 卡：
   - 昨日总 GMV（liveRevenue）
   - 昨日净成交（netRevenue）
   - 昨日消耗（qianchuanSpend）
   - 整体支付 ROI（paymentRoi）*新增*
   - 净成交 ROI（netRevenueRoi）作为辅助
3. 主播排名表：按净成交降序，展示 GMV、净成交、消耗、ROI、退款率
4. 漏斗图：曝光 → 观看 → 成交 → 净成交（帮助老板快速理解转化链路）

### 运营视角（主播赛道）

**核心问题**：哪个主播效率异常？哪个环节流失最大？

**首屏布局：**
1. 顶部工具栏：日期范围、直播间、账号、刷新
2. 异常清单：自动标红/黄/绿的指标项
3. 数据表格：主播 × 核心指标
4. 散点图：ROI vs 消耗
5. 雷达图：Top 5 主播能力矩阵
6. 时段效率热力图 *新增*：横轴时段，纵轴主播，颜色 = 每小时净成交

**数据表格列：**
- 主播名
- 净成交（netRevenue）
- 消耗（qianchuanSpend）
- 净成交 ROI（netRevenueRoi）
- 退款率（returnRate）
- 千次观看成交金额（revenuePerThousandViews）*新增*
- 曝光进入率（exposureEntryRate）*新增*
- 每小时订单人数（hourlyOrderPeople）*新增*

### 主播视角（账号赛道 + 周环比）

**核心问题**：我的表现怎么样？大号小号哪个更适合我？本周比上周进步了吗？

**账号赛道首屏：**
1. 顶部工具栏：日期范围、主播、产品
2. 账号对比表：大号 vs 小号的 GMV、净成交、ROI、退款率、客单价
3. 大小号效率差异条形图

**周环比首屏：**
1. 顶部工具栏：日期、直播间、主播
2. 本周 vs 上周同天数据表
3. 趋势 mini 折线图：GMV / ROI / 退款率
4. 接播场次标记：显示"接播自前序，本场净增 GMV ¥X" *新增*

## 数据可视化完整度

### 已充分利用的指标（约 70%）

- 交易：liveRevenue、netRevenue、qianchuanSpend、refundAmount
- 流量：exposureCount、cumulativeViewers
- 转化：dealPeople、dealItems、viewConversionRate
- 效率：netRevenueRoi、returnRate、averageOrderValue、gmvAverageOrderValue
- 节奏：durationHours、hourlyNetRevenue、hourlyExposure

### 待补充利用的指标（约 30%）

| 优先级 | 指标 | 使用位置 |
|---|---|---|
| P1 | paymentRoi | 老板日报总览卡 |
| P1 | revenuePerThousandViews | 运营数据表格 |
| P1 | exposureEntryRate | 运营数据表格 + 漏斗图第一层 |
| P2 | hourlyViewers / hourlyOrders / hourlyOrderPeople / hourlyGmv / hourlySpend | 运营时段热力图 |
| P2 | 接播链信息 | 主播视角接播标记 |
| P3 | operator_name / product_name / schedule_notes | 运营/产品交叉分析（后续迭代） |

## 交互状态

| 状态 | 处理方式 |
|---|---|
| 加载中 | 骨架屏；工具栏可交互，主内容区显示 spinner |
| 空数据 | 显示"该条件下没有已确认的数据单"；提示检查日期/直播间/账号 |
| 部分数据缺失 | 在表格中显示"—"并 tooltip 说明"净成交金额未填写" |
| 错误 | 顶部 banner 显示错误信息，保留上一次成功数据（如有） |
| 无权限 | 项目无账号系统，暂不需要 |

## 响应式与可访问性

- 桌面端：表格横向滚动，图表 2×2 网格
- 平板：表格折叠为卡片，图表单列
- 移动端：只显示 KPI 卡和排名表，图表默认折叠，点击展开
- 触摸目标最小 44px
- 图表提供替代数据表格（屏幕阅读器可读）
- 颜色不仅是红绿，还要配合图标/文字标签

## 不在本次范围

- PNG 截图导出
- 飞书推送（由 AI 拿到 interpret 数据后自行处理）
- 前端内嵌 AI 可读摘要区
- 按运营人员/产品的深度交叉分析
- 实时数据展示
