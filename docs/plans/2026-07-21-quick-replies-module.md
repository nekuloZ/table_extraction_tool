# 中控快捷回复模块（匹配器 + 准确度测试台）实施计划

> 日期：2026-07-21 ｜ 评审：/plan-ceo-review（HOLD SCOPE）+ 外部声音二审 + /plan-design-review（7 pass 全过）｜ 状态：已评审，待实施
> 输入：`无线水泵直播话术/artifacts/快捷短语分表与对照表-v3.md`（**种子唯一权威**：29 条回复 + 9 条禁发区 = 38 条）、`workspace/test-quick-replies.cjs`（引擎原型，189 条真实提问回归基线 94.2%）
> 落地分支：**新建独立分支**（当前 worktree 在 codex/vps-history-refactor 且有未提交杂项，不混入）
> 设计契约：全部 UI 决定以本仓库 `design.md`（已确认 10/10）为准

## 1. 背景与目标

三期直播评论诊断证明：快捷回复错配每场 ≥12 处，且「加管多少钱」类送分题答不出。本模块解决两件事：

1. **匹配器**：中控复制观众发的话粘贴进工作台，本地匹配出该回哪条，一键复制（禁发区命中显示「转人工」警示卡）。
2. **准确度测试台**：把一场评论导出 md 粘贴进来，回归跑出覆盖率 / 无匹配 / 撞车 / 禁发区四个清单，用于话术上线前验证和下播后复盘。

**为什么必须 PG + CRUD UI（唯一硬理由）**：直播中发现错配要**当场改**，等不了改文件重新部署。其余形态（repo 内 JSON 随部署灌库）都死在这一点上。

## 2. 范围

**In scope（两个功能，HOLD SCOPE 不加不减）**

- `quick_replies` 话术库（Postgres 唯一数据源，CRUD + 种子 38 条 + 关键词冲突检测）
- 匹配器（客户端本地匹配，抗 VPS 抖动）
- 准确度测试台（客户端跑回归，基线 94.2%）
- 无匹配粘贴落库（灰度复盘数据源）

**NOT in scope（明确推迟）**

- 评论上报进后端（扩展→API→Postgres）：Phase 2，当前评论刻意不出扩展本机，不动。
- 直播间实时自动推荐（扩展 popup 内嵌匹配）：Phase 3，依赖评论上报。
- 百应原生快捷回复双向同步：先单源（工作台为源，人工同步到百应），跑顺再说。
- 徽章/「问询」分类匹配：分类只在百应页面 DOM 里有，接口拿不到，无数据源不做。
- 多直播间/多账号话术库隔离：当前一个品类一套话术，加 `scope` 列是过度设计。

## 3. What already exists（复用清单）

| 已有 | 复用方式 |
|---|---|
| `test-quick-replies.cjs` 引擎原型 + `questionMark` 提问过滤器 | 移植为纯 ESM 引擎（**过滤器一并移植，否则覆盖率对不上基线**） |
| v3 对照表（29 回复 + 9 禁发区 + ①-⑧优先级顺序） | 种子唯一权威；脚本 manualKw 独有的 盐水/污水/淤泥 三词并入对应禁发区行 |
| 原始评论 md ×3（Downloads） | 复制为 `test/fixtures/live-comments-*.md` golden 语料（原始文件，可端到端测解析+过滤） |
| `frontend/dashboard/src/competitors/competitorTableModel.js` 纯 ESM + `test/competitors-frontend-contract.test.js` 用 `pathToFileURL` 动态 import | **引擎共享的已验证模式**：纯 ESM 放 dashboard src，node:test 动态 import。不做 vite alias、不做 CJS/ESM 双导出（物理不可能，且 pretest 会先 build dashboard，错一落地 npm test 全炸） |
| `src/routes/competitors.js` 薄路由样板 | 照抄形状 |
| `test/competitor-collection-route.test.js` supertest 样板 | 路由 contract test 照抄（mock service DI，不起真库） |
| `src/db/migrations.js` 既有种子先例（schedule_rooms / schedule_streamers，均带唯一冲突目标） | 参考但改进：见 §6 种子策略 |
| `Layout`/`Sidebar`、`DataTable`、语义 token、§8 状态语言、§7 控件规则 | 页面外壳、库管理表格、全部视觉与状态规格 |
| 扩展 `background.js` 上报链路 | 本模块不用，Phase 2 备用 |

## 4. Dream state delta

```
现在：v3 话术在 md 文件里，百应各存一份，错配靠诊断报告事后发现
本计划后：话术库唯一数据源 + 上线前可回归（含 best 断言）+ 直播中粘贴即匹配 + 无匹配有记录
12 个月：评论上报 → 每场自动语料回归 → 扩展 popup 实时推荐 → 错配率成周报指标
```

## 5. 系统架构

```
┌─ 浏览器：dashboard (React) ─────────────────────────────────┐
│  QuickRepliesView                                           │
│   ├─ tab1 匹配器(默认)  ← quickReplyMatcher.js 纯 ESM 本地匹配 │
│   ├─ tab2 库管理        ← DataTable + CRUD(成功后 refetch 库) │
│   └─ tab3 测试台        ← 同引擎跑语料回归                    │
│     无匹配粘贴 ──fire-and-forget POST──┐                     │
└──────────│─────────────────────────────│───────────────────┘
     GET /api/quick-replies (打开页拉一次) │
           ▼                              ▼
   src/routes/quick-replies.js ── service ── repository ── Postgres
                                                         ├─ quick_replies
                                                         └─ quick_reply_no_match_logs
   引擎唯一源文件：frontend/dashboard/src/quick-replies/quickReplyMatcher.js（纯 ESM 零依赖）
   node:test 经 pathToFileURL 动态 import 同一文件（无第二份拷贝）
```

## 6. 数据模型

```sql
CREATE TABLE quick_replies (
  id            SERIAL PRIMARY KEY,
  kind          TEXT NOT NULL DEFAULT 'reply' CHECK (kind IN ('reply','manual_zone')),
  category      TEXT NOT NULL,
  keywords      JSONB NOT NULL,                  -- 触发词数组，随全库 JSONB 惯例
  reply_text    TEXT NOT NULL,                   -- manual_zone 行存人工动作说明
  priority      INTEGER NOT NULL,                -- v3 md ①-⑧顺序，小的先匹配
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE quick_reply_no_match_logs (
  id            SERIAL PRIMARY KEY,
  pasted_text   TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**种子策略（修二审 #2）**：`INSERT INTO quick_replies (...) SELECT ... WHERE NOT EXISTS (SELECT 1 FROM quick_replies)`——**仅空表灌种**。不设唯一约束（priority 可编辑、用户删除要生效、删除后重启不复活）。种子内容以 v3 md 为唯一权威（D5）：29 条回复按 ①-⑧ 顺序编 priority 1-29，禁发区 9 行 priority 101-109。

## 7. API 契约（同步更新 docs/api-contract.md）

| 方法 | 路径 | 说明 | 响应 |
|---|---|---|---|
| GET | `/api/quick-replies?enabled=true` | 列表（打开页拉一次） | `{data:[...]}` |
| POST | `/api/quick-replies` | 新增条目 | **统一 201** `{data}`；与同 kind 条目关键词重叠 → 201 `{data, warnings:[{entryId, sharedKeywords}]}`（**跨 kind 不算冲突**） |
| PUT | `/api/quick-replies/:id` | 编辑 | 同上 warnings 契约 |
| DELETE | `/api/quick-replies/:id` | 硬删 | `{data:{id}}` |
| POST | `/api/quick-replies/no-match-log` | 无匹配落库（fire-and-forget） | 201；空文本/>2KB → 400 |

无 `/match`、无 `/test` 端点——匹配与回归全在客户端（D3 决策）。

## 8. 匹配引擎（客户端，纯 ESM）

- 唯一源文件 `frontend/dashboard/src/quick-replies/quickReplyMatcher.js`，纯 ESM 零依赖；node:test 用 `await import(pathToFileURL(file).href)` 消费同一文件。
- `matchEntry(entries, text)`：按 priority 升序遍历 enabled 条目，`text.includes(keyword)` 命中即记；返回 `{ best, alternatives[], manualZoneHit }`。**渲染规则：manualZoneHit 压制 best**（警示卡优先展示，二审 #9）。
- `runCorpusTest(entries, corpusText)`：**先跑 `questionMark` 过滤器**（与基线脚本同一正则，判定「需要回答的提问」），再逐条匹配；输出覆盖率/无匹配/撞车/禁发区四清单 + best 命中分布。
- 语料解析：剥 BOM、兼容 CRLF、跳过主播行（昵称含「无线水泵厂商」，昵称列表做成参数便于以后加号）、不可解析行计数返回。

## 9. 前端页面（设计规格，全部对齐 design.md 契约）

### 9.1 页面定位（契约 §2 格式）

| 页面 | 主要用户 | Primary action |
|---|---|---|
| `/quick-replies` | 直播中控（次：运营） | 粘贴观众评论 → 复制匹配话术 |

场景：直播进行中高压快速操作，单轮「复制评论→匹配→复制话术」目标 <10 秒。用户的真实动线是百应中控台 ⇄ 工作台反复切窗——**切窗成本是本页面设计的核心约束**。

### 9.2 信息架构（契约 §4 五层映射）

- 外壳：`Layout`/`Sidebar`，navSections「运营」组新增「快捷回复」。
- **匹配器 tab（默认首屏）**：①粘贴输入区 → ②结果卡区（首屏视觉重心）→ ③alternatives 折叠区。粘贴后输入区收窄为单行摘要，结果卡与输入区同屏出现，1080p 下不需滚动。
- **库管理 tab**：①库概览一行（总条数 / enabled 数 / 最近修改时间）→ ②DataTable（核心工作面）→ ③新增按钮（主操作）。
- **测试台 tab**：①语料粘贴区 → ②覆盖率主指标（等宽数字 + 与基线 94.2% 差值）→ ③四清单（证据）→ ④重跑 / 复制结果（操作）。
- **tab 切换不清空**（状态提升到 view 层）：匹配器的输入与结果、测试台的语料与报告，切走切回保持。契约 §4.6 禁静默状态丢失；直播中「匹配器发现错配 → 切库管理改 → 切回验证」动线依赖这一条。
- 注册三处：`router.jsx`、`Sidebar.jsx` navSections、`src/app.js` spaRoutes（缺一刷新 404）。

### 9.3 直播主旅程时序（键盘流即交互骨架）

1. 百应中控台选中观众评论 Ctrl+C
2. Alt-Tab 到工作台（`/quick-replies` 常驻标签页）
3. 粘贴框已自动聚焦（页面加载即 focus），Ctrl+V → `onPaste` 立即匹配（无需按键/点击）
4. 结果替换式单卡出现（旧结果销毁，**永不堆叠**，D6）；焦点自动移至复制按钮
5. Enter 复制 → 按钮原地变 success ✓「已复制」1.5s（可打断重来，只重置计时器不堆 toast，契约 §8.2）→ 焦点回粘贴框并全选旧文本
6. Alt-Tab 回百应粘贴发送；下一条评论直接 Ctrl+V 覆盖，循环回 3

### 9.4 匹配器组件规格（token 级）

- 粘贴框：`surface` 底、`border` 1px、8px 圆角、padding 16px、最小高 120px、14-15px/22px、占位文字 `muted`：「从百应复制观众评论，粘贴到这里」
- 结果卡：`surface` + 1px `border` 分组、无阴影（§5.4）；话术全文默认折叠 3 行 +「展开」；复制按钮 = 卡内第一视觉：`primary` 实心、高 40px、8px 圆角（禁胶囊，§5.4）、14px
- 命中关键词：粗体 + `accent` 下划线（文字+形状双通道，§5.2/§9.4）
- alternatives：默认收起「还有 N 条可能匹配」，`aria-expanded`/`aria-controls`
- 无匹配卡：说明「没匹配到话术，已自动记录」+ 主操作按钮「去库管理补一条」（深链库管理 tab 并预填关键词）+ 静默 POST no-match-log
- 禁发区警示卡：`surface` 底 + `danger` 1px 边框 + lucide `AlertTriangle` 图标 + 「转人工处理」标题（`ink`）+ 人工动作说明正文（`ink-soft`）+ 原始评论保留可见便于核对；**无复制按钮、不展示任何最接近话术（D5）**；颜色只作增强，信息由图标+文字承载（§5.2 禁只靠颜色）
- 自动复制 toggle：默认关（D4）；开启时仅「无禁发区命中且有唯一 best」才自动写剪贴板
- **复制按钮必须带 `document.execCommand('copy')` fallback**——生产 `http://159.75.92.235:27890` 非安全上下文，`navigator.clipboard` 不可用（本地 127.0.0.1 有例外，开发时察觉不到）

### 9.5 库管理规格

- DataTable 列：priority（等宽，可编辑）/ 分类 / 关键词（chips，短标签胶囊仅此处合规 §5.4）/ 话术（截断 60 字 + title 全文）/ 状态（文字标签；disabled 行 `muted` + 「已禁用」标签，不灰到看不见，§8.2）/ 操作（编辑·禁用·删除）
- 删除：确认弹窗（焦点陷阱、Escape 关闭、焦点返回触发按钮，§9.3），弹窗内复述条目前 20 字防误删（§7 危险操作防误触）
- 新增/编辑表单：关键词 chips 输入；保存后 warnings 黄条 = `warning` 图标 + 文字「与『分类名』共享关键词：X、Y」+ 不阻断说明；**CRUD 成功后 refetch 库，保证匹配器 tab 内存快照同步**（二审 #10）；refetch 失败 → 页面顶部 `info` 条「列表已更新，匹配器稍后重试同步」（partial，§8.2）
- 空搜索：「没有匹配的话术」+ 清空筛选次操作

### 9.6 测试台规格

- 运行态：按钮 loading + `aria-busy`；实测 <300ms 可省骨架但按钮态保留
- 覆盖率主指标：等宽 tabular numbers（§5.3，非一级金额衬线 TYPO-01）+ 与基线 94.2% 差值
- 达标：`success` 图标 + 「覆盖率 94.6%，高于基线 94.2%」；不达标：`warning`（质量提醒非系统错误，§8.2 partial 语义）
- 四清单空态：撞车清单为空 → `success` 态「没有撞车」；无匹配清单逐条可点击 → 预填库管理新增表单（与无匹配卡同链路）
- 语料超 200KB / 0 行可解析：错误卡 + 格式示例（`- [HH:MM:SS] 昵称：内容`）

### 9.7 状态矩阵（契约 §8.1 对齐）

| 工作面 | Loading | Empty | Error | Success | Partial |
|---|---|---|---|---|---|
| 匹配器 | 库加载中：粘贴框骨架（禁输入） | 首次进入：占位引导文案 | 库加载失败：错误卡+重试，明示匹配不可用 | 复制成功：按钮 ✓ 1.5s | refetch 失败：info 条+稍后重试 |
| 库管理 | DataTable 骨架行 | 空库=错误卡「库为空，请检查迁移」（非空白） | CRUD 400：表单内联错误；500：错误条+重试 | 保存后表格原位更新 + 行内反馈 | disabled 行 muted+标签 |
| 测试台 | 运行中按钮 loading + aria-busy | 未粘贴：占位+格式示例 | 0 行可解析：错误卡+示例 | 报告渲染 + 覆盖率达标/不达标语义 | 跳过 N 行计数提示 |

### 9.8 主题（THEME-01）

全部视觉使用语义 token，禁写死颜色。禁发区警示卡 / warnings 黄条 / success 反馈 / 测试结果语义在 Light/Dark 各验一遍，纳入 `verify-frontend-design.js` MODULE_CASES 双主题截图矩阵（T10）。

### 9.9 键盘与可访问性

- 结果卡容器 `aria-live="polite"` `role="status"`；禁发区命中 `aria-live="assertive"`（高危状态，值得打断）
- 键盘流（§9.3）：粘贴（自动匹配）→ 焦点落复制按钮 → Enter 复制 → 焦点回粘贴框全选旧文本
- 全站兜底：2px focus ring、`prefers-reduced-motion` 下取消非必要动效（复制按钮 ✓ 变形、结果卡入场）、触控目标 ≥44px
- 复制按钮 tooltip「Enter 复制」；自动复制 toggle 用文字开关（非裸图标，§5.7/§9.3）

### 9.10 响应式声明

桌面优先（直播主战场）。`<768px`：粘贴框全宽、结果卡单列、复制按钮全宽 ≥44px；库管理 DataTable 走契约既定横向滚动 + 固定首列（§5.6），不自造卡片视图；320px 下页面标题 / primary action 不互遮（§9.2）。

## 10. 数据流（含 shadow paths）

```
匹配器：
 粘贴文本 ─▶ trim/非空校验 ─▶ 本地匹配 ─▶ 渲染结果卡(替换式)
   │空            │空→提示「粘贴点什么」  │无命中→无匹配卡+POST no-match-log(失败静默)
   │>5KB→截断并提示                      │禁发区→警示卡(压制 best)

测试台：
 md 文本 ─▶ 剥BOM/CRLF ─▶ 逐行解析 ─▶ questionMark 过滤 ─▶ 回归统计 ─▶ 四清单渲染
   │>200KB→拒绝并提示   │0 行可解析→错误卡「格式不对，示例…」
                        │0 行通过过滤→提示「没有识别到提问」

CRUD：
 表单 ─▶ 前端校验(关键词≥1, 回复非空) ─▶ POST/PUT ─▶ 成功 refetch 列表
          │后端 400→表单内联错误        │warnings→黄色冲突提示条(不阻断保存)
                                        │refetch 失败→info 条(partial)
```

## 11. 状态机（条目生命周期）

```
        ┌──────────┐  禁用   ┌───────────┐
        │ enabled  │ ──────▶ │ disabled  │（匹配/测试均跳过）
        └──────────┘ ◀────── └───────────┘
             │ 删除（硬删）        │ 删除（硬删）
             ▼                   ▼
           [不存在]  ── 无恢复路径，重启不复活（种子仅空表灌入）
```

非法转换：无（两态+硬删）。disabled 不进匹配结果但保留在库管理可见（muted+「已禁用」标签），防误删。

## 12. 错误与救援注册表

| 代码路径 | 异常类 | 捕获？ | 动作 | 用户看到 |
|---|---|---|---|---|
| POST/PUT 条目 | ValidationError（空关键词/空回复/超长） | Y | 400 + 字段级错误 | 表单内联错误 |
| POST/PUT 条目 | UniqueViolation | N/A | 不设唯一约束，靠同 kind warnings | — |
| no-match-log | PayloadTooLarge（>2KB） | Y | 400 | 无（fire-and-forget，console.warn） |
| 所有路由 | pg ConnectionError | Y（Express next→500） | `{error}` | 页面错误条 + 重试按钮 |
| 前端复制 | navigator.clipboard undefined/拒绝 | Y | execCommand fallback → 再失败则选中文本提示 Ctrl+C | 「已复制」或「请手动 Ctrl+C」 |
| 前端 refetch | GET 失败（CRUD 后） | Y | 保留旧快照 + info 条 | 「列表已更新，匹配器稍后重试同步」 |
| 语料解析 | 不可解析行 | Y | 跳过并计数 | 「跳过 N 行」 |
| 语料解析 | 0 行可解析 / 0 行通过过滤 | Y | 不跑回归 | 错误卡 + 格式示例 |

## 13. 失败模式注册表

| CODEPATH | FAILURE MODE | RESCUED? | TEST? | USER SEES? | LOGGED? |
|---|---|---|---|---|---|
| 匹配 | 库未加载（GET 失败） | Y | Y | 错误条+重试 | console |
| 匹配 | 无命中 | Y | Y | 无匹配卡 | no_match_logs 表 |
| 匹配 | 禁发区命中 | Y | Y | 警示卡转人工 | console |
| 复制 | 非安全上下文 | Y | Y | fallback 复制成功 | 无 |
| CRUD | 同 kind 关键词撞车 | Y | Y | 黄色警告条 | 无 |
| CRUD | refetch 失败（两 tab 快照不一致） | Y | Y | info 条+重试 | console |
| 回归 | BOM/CRLF/GBK 残留 | Y | Y | 正常解析 | 跳过计数 |
| 回归 | 语料 >200KB | Y | Y | 拒绝提示 | 无 |
| 种子 | 非空库重启 | Y | Y（断言行数不变） | 无（幂等） | migrate 日志 |
| 部署 | migration 失败 | Y | 手动 | 容器启动失败不可用 | compose logs |

无 CRITICAL GAP（无 RESCUED=N 且静默的行）。

## 14. 测试计划

- **引擎单测（node:test，pathToFileURL 动态 import）**：
  - golden 语料 = 三份**原始**评论 md（从 Downloads 复制进 `test/fixtures/`），端到端覆盖「解析→questionMark 过滤→匹配」全链路。
  - 断言：覆盖率 ≥94.2%（178/189）；无匹配集合 ≈ 预期 11 条（应转人工集合）；禁发区命中集合正确。
  - **37 条撞车样本逐条标注期望 best 并断言**（D6）——线上复制的是 best，覆盖率绿而 best 错等于没测；期望 best 按 md v3 的 ①-⑧ priority 顺序标注（与 D5 自洽）。
  - 另加：BOM/CRLF/空语料/纯主播行/emoji 昵称/5KB 单条。
  - 种子幂等测试：对非空库再跑种子逻辑，断言行数不变（二审 #2 防回归）。
- **路由 contract（supertest）**：五端点形状、400 校验、201+warnings 契约、跨 kind 重叠**不**报警、no-match-log 201/400。
- **前端接线 contract（正则断言）**：router.jsx/Sidebar/spaRoutes 三处注册（spaRoutes 断言为本模块新增的延伸）、view 引用引擎路径、复制按钮含 execCommand fallback、结果区含 aria-live、禁发区卡含「转人工」文字（非纯颜色）。
- **2am 信心测试**：golden 全绿 + 三组 contract 全绿即可发。
- **敌对 QA**：5KB emoji 混杂粘贴、连续 50 次快速匹配、空库 GET、重复提交同一新增表单、删除一条后重启验证不复活。
- 无时间/随机/外部依赖 → 无 flakiness 风险。无负载测试需求（毫秒级）。

## 15. 部署与回滚

```
新建独立分支（off 主分支，不含 vps-history 杂项）
  → migration(migrate() 启动即跑; 种子仅空表灌入)
  → vite build(dashboard dist) → deploy.sh 部署(VERSION 递增)
  → 冒烟：/health → GET /api/quick-replies(应返回 38 条=29回复+9禁发区)
        → /quick-replies 直达刷新 200 → 粘贴「加管多少钱」应命中含价目条
        → 粘贴「能抽海水吗」应出警示卡转人工
```

回滚：切回上一 release 重启即可——新表为纯增量，旧代码不理会它，无回滚窗口风险；**独立的提交边界是回滚干净的前提**（D7）。

## 16. 可观测性

- `quick_reply_no_match_logs`：每周复盘 `SELECT pasted_text, count(*) GROUP BY 1 ORDER BY 2 DESC` → 补条目依据。
- 前端 console 结构化日志（match no-hit / corpus skip count / clipboard fallback used）。
- 无新增告警（内部工具）；故障信号 = 页面错误条。

## 17. 关键实现决策（评审已锁定）

1. 匹配引擎放客户端（D3）：抗 VPS 抖动，后端只 CRUD + no-match-log。
2. 无匹配落库（D4）：灰度复盘数据源。
3. 引擎形态：纯 ESM 放 `frontend/dashboard/src/quick-replies/`，node:test 动态 import 同一文件；**禁止** vite alias / CJS+ESM 双导出（二审 #1）。
4. 种子以 v3 md 为唯一权威（D5-CEO）；仅空表灌入（`WHERE NOT EXISTS`），删除不复活（二审 #2）。
5. 种子补齐：脚本 manualKw 独有的 盐水/污水/淤泥 并入对应禁发区行。
6. golden 断言含 37 条撞车样本的期望 best（D6-CEO）；questionMark 过滤器随引擎移植。
7. 独立分支落地（D7）。
8. API 统一 201 + warnings 字段；warnings 只算同 kind 重叠（二审 #7/#9）。
9. `keywords` 用 JSONB、`kind` 加 CHECK（随全库惯例，二审 #8）。
10. manualZoneHit 压制 best 渲染；CRUD 成功后 refetch 库快照（二审 #9/#10）。
11. 复制按钮 execCommand fallback（生产 HTTP 非安全上下文）。
12. 首屏默认 tab = 匹配器。
13. jarvis-os-v3 的 `project-workspaces/无线水泵直播话术/workspace/test-quick-replies.cjs` 头部加 superseded 注释，指向本模块，不再维护。
14. PG+CRUD 唯一硬理由明写：直播中发现错配要当场改，等不了重新部署。
15. 键盘流即交互骨架（§9.3）：页面加载粘贴框自动聚焦 → onPaste 自动匹配 → 焦点落复制按钮 → Enter 复制 → 焦点回粘贴框全选旧文本（设计评审 #6.3）。
16. 自动复制 toggle 默认关（D4-设计）；开启时仅「无禁发区命中且唯一 best」生效。
17. 禁发区警示卡：`danger` 边框 + 图标 + 文字标题，无复制按钮、不显示最接近话术（D5-设计）；原始评论保留可见。
18. 结果替换式单卡，永不堆叠（D6-设计）。
19. tab 切换不清空（匹配器输入/结果、测试台语料/报告，状态提升到 view 层，设计评审 #1.3）。
20. 空态文案带主操作：无匹配卡深链库管理预填（D4 落库价值的 UI 闭环）。
21. 全部视觉走语义 token（禁写死颜色），双主题截图纳入 MODULE_CASES（THEME-01）。

## 18. Implementation Tasks

- [ ] **T0 (P1, human: ~10min / CC: ~2min)** — git — 新建独立分支
  - Surfaced by: 二审 #6 / D7
  - Verify: `git branch --show-current` 为新分支，基线不含 vps-history 未提交杂项
- [ ] **T1 (P1, human: ~2h / CC: ~20min)** — db — migrations + repository + 种子 38 条（仅空表灌入）
  - Surfaced by: §6 / 二审 #2 #4
  - Files: `src/db/migrations.js`, `src/db/repositories/quick-reply-repository.js`, **`test/migration-groups.test.js`（硬编码分组名单，必须同步加 quick_replies 组）**
  - Verify: 启动后 GET 返回 38 条；非空库重启行数不变；migration-groups 测试绿
- [ ] **T2 (P1, human: ~2h / CC: ~20min)** — api — CRUD + no-match-log，201+warnings 契约（同 kind 检测）
  - Surfaced by: §7 / 二审 #7 #9
  - Files: `src/routes/quick-replies.js`, `src/services/quick-reply-service.js`, `server.js`, `src/app.js`
  - Verify: supertest contract 全绿
- [ ] **T3 (P1, human: ~3h / CC: ~30min)** — engine — 纯 ESM 引擎 + golden 单测（含 37 条 best 标注）
  - Surfaced by: §8 §14 / 二审 #1 #3 / D5 D6
  - Files: `frontend/dashboard/src/quick-replies/quickReplyMatcher.js`, `test/quick-reply-matcher.test.js`, `test/fixtures/live-comments-*.md`（从 Downloads 复制）
  - Verify: `node --test test/quick-reply-matcher.test.js`，覆盖率 ≥94.2%
- [x] **T4 (P1, human: ~4h / CC: ~40min)** — frontend — 匹配器 tab（默认首屏），按 §9.3/§9.4 规格：自动聚焦→onPaste 匹配→替换式结果卡→Enter 复制（execCommand fallback）→无匹配上报；禁发区警示卡；aria-live
  - Surfaced by: §9.3 键盘流 / §9.4 组件规格 / D4-D6
  - Files: `frontend/dashboard/src/views/QuickRepliesView.jsx`, `frontend/dashboard/src/quick-replies/`
  - Verify: 手动粘贴「加管多少钱」命中含价目条；HTTP 下复制可用；禁发区警示卡压制 best 且无复制按钮；tab 切换不清空
- [x] **T5 (P1, human: ~2h / CC: ~20min)** — frontend — 库管理 tab，按 §9.5 规格：DataTable 列定义、删除确认弹窗、warnings 黄条、成功后 refetch
  - Surfaced by: §9.5 / 二审 #10 / 设计评审 #4.2
  - Verify: 同 kind 撞词出黄条，跨 kind 不报；删除需确认且复述条目前 20 字；改完后匹配器 tab 用新库
- [x] **T6 (P1, human: ~2h / CC: ~20min)** — frontend — 测试台 tab，按 §9.6 规格：四清单 + 覆盖率主指标（等宽+基线差值）+ 达标/不达标语义 + 无匹配逐条预填链路
  - Surfaced by: §9.6 / 设计评审 #5.3
  - Verify: 粘贴 07-20 晚场 md，覆盖率 ≈94.2% 基线
- [x] **T7 (P1, human: ~1h / CC: ~10min)** — frontend — 路由/Sidebar/spaRoutes 注册 + 前端 contract test（含 aria-live、警示卡非纯颜色断言）
  - Surfaced by: §9.2（刷新 404 坑）/ §14
  - Files: `router.jsx`, `Sidebar.jsx`, `src/app.js`, `test/quick-replies-frontend-contract.test.js`
  - Verify: 构建后 `/quick-replies` 直达刷新 200
- [ ] **T8 (P2, human: ~1h / CC: ~10min)** — docs — api-contract.md + docs/modules/quick-replies.md（照 module-template）+ frontend-component-reuse.md 补新组件
  - Surfaced by: 项目约定
- [ ] **T9 (P2, human: ~5min / CC: ~1min)** — 旧脚本 — 加 superseded 注释
  - Surfaced by: §5 DRY / 二审 #5（路径修正）
  - Files: jarvis-os-v3 `project-workspaces/无线水泵直播话术/workspace/test-quick-replies.cjs`
- [ ] **T10 (P2, human: ~30min / CC: ~10min)** — 交付 — `scripts/verify-frontend-design.js` 的 **MODULE_CASES 加 /quick-replies（含双主题截图）**（否则校验不看新页面=空验证）+ 部署冒烟
  - Surfaced by: §9.8 THEME-01 / 二审 #5
  - Verify: `npm run verify:frontend-design` 真实覆盖新页面双主题；冒烟四步全过

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 | clean | HOLD SCOPE；D1-D4 裁定（全栈 CRUD / 匹配客户端 / 无匹配落库）；0 critical gaps |
| Outside Voice | Codex→Claude 子代理（Codex CLI 报错回退） | Independent 2nd opinion | 1 | clean | 10 findings 全部裁定：D5-D8 采纳 4 项决策 + 9 项零取舍修正 |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | clean | score: 4/10 → 9/10，3 决策（D4-D6：手动复制/警示卡无话术/替换式单卡）+ 切窗旅程、状态矩阵、token 规格全部落地 §9 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 0 | — | 未跑（建议下一步） |

- **CODEX:** Codex CLI 两轮均因模型版本报错（`gpt-5.6-terra` 要求更新 CLI），按流程回退 Claude 子代理完成两次外部声音。
- **CROSS-MODEL:** CEO 轮无对立分歧；设计轮子代理抓到的最大漏项是「切窗成本」与 Light/Dark 主题缺席，已转化为 §9.3 旅程时序与 §9.8 主题声明，非方向冲突。
- **VERDICT:** CEO + OUTSIDE VOICE + DESIGN CLEARED——可以进入实现；eng review required（gstack 流程的发货门禁，可视情况跳过直接开工）。

NO UNRESOLVED DECISIONS
