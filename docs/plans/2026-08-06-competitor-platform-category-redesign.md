# 同行采集：平台类目归属重构方案

> 日期：2026-08-06
> 状态：代码实施完成，待发布与真实环境验收
> 范围：同行目标创建、抖店登录会话类目确认、分类数据模型与分析筛选

## 1. 结论

本轮不改变现有职责边界：终端管理本机抖店登录会话，服务端管理同行目标与任务，插件只读取页面证据并执行任务，Web 只配置和展示服务端投影。

要解决的问题不是“让插件按类目筛选页面”，而是把同行的分类口径从三个自由文本字段收敛为可追溯的抖店平台类目路径。平台类目只用于：

- 同行目标归类；
- 分析页筛选与分组；
- 校验当前登录抖店账号是否具备该类目的查询资格。

它不作为精选联盟或电商罗盘页面自动化的 DOM 操作参数。达人目标与企业目标继续按各自页面链路采集，任务仅携带目标与会话身份。

## 2. 设计决定

### 2.1 分类口径

- 类目目录采用抖店/抖音电商平台口径，而非国家统一分类标准。
- 服务端保存统一的平台类目目录和目录版本。
- **全量平台目录来源固定为精选联盟 `daren-square` 的 `square/filter`**：它返回完整、带层级编码的平台类目树，是服务端目录与目录版本的唯一来源。
- **会话能力来源固定为电商罗盘 `shop/chance/rank-talent` 的“行业类目”级联**：它反映当前店铺所在/可用于企业同行采集的类目范围。服务端只展示“精选联盟全量目录 ∩ 当前电商罗盘会话范围”。
- 2026-08-07 实测同一路径编码一致：`智能家居=7 → 五金/工具=1000001142 → 机电五金=1000001145 → 泵=1000001345`。因此两个页面不是两套类目身份：精选联盟负责完整目录，电商罗盘负责店铺范围。
- 每个本机抖店会话确认后上报自身可查询的叶子类目；Web 只显示“平台目录 ∩ 当前会话已确认可用类目”。
- 只允许选择叶子类目，保存完整节点路径、叶子节点 ID、目录版本和确认时间。层级数不在 UI 中写死为三级：当前实测路径为“行业根节点 + 一级/二级/三级叶子”四段，前端按节点数组渲染。
- `analysisSegment` 是可选的内部业务细分，例如“无线水泵”；它不替代平台类目。

### 2.2 创建同行目标的用户流程

1. 搜索同行账号并从候选中选择一个实际平台账号（保存 canonical platform UID，而非展示名称）；
2. 选择一个已登录、且类目已确认的“抖店登录会话”；
3. 打开单入口级联，选择一个可用叶子类目；
4. 可选填写内部业务细分；
5. 创建同行目标。

抽屉删除“所属行业 / 一级品类 / 细分品类”三个自由文本输入框。抽屉中回显的平台类目格式为：

`智能家居 / 五金·工具 / 机电五金`

### 2.3 会话与类目的状态机

会话的登录状态和类目确认状态必须分开、持久化，禁止再将所有异常显示为“需要登录”。服务端从两份投影计算 `isReady`，Web 只读取该结论，不自行拼装状态。

| 情况 | Web 表现 | 能否创建目标 |
| --- | --- | --- |
| 未选择会话 | 提示先选择会话 | 否 |
| 登录确认中 / 类目确认中 | 显示确认中 | 否 |
| 已登录且有可用类目 | 显示可用 | 是 |
| 已登录但无可用类目 | 明确提示无可查询类目 | 否 |
| 登录失效 | 提示重新登录 | 否 |
| 目录或权限版本过期 | 保留草稿，提示重新选择类目 | 否 |

会话创建后由终端自动打开并确认抖店登录状态。插件从精选联盟 `daren-square` 读取完整目录，从电商罗盘 `rank-talent` 读取该店铺的可查询范围；终端将两者以同一套 ID 回传服务端。Web 不直连终端。

### 2.4 数据模型

删除同行目标上的旧字段：

- `industry`
- `primaryCategory`
- `subCategory`

新增或收敛为：

```json
{
  "platformCategoryPath": {
    "catalogVersion": "string",
    "confirmedAt": "ISO-8601",
    "nodes": [
      { "id": "string", "name": "智能家居", "level": 1 },
      { "id": "string", "name": "五金·工具", "level": 2 },
      { "id": "string", "name": "机电五金", "level": 3 }
    ],
    "leafId": "string"
  },
  "analysisSegment": "无线水泵"
}
```

服务端还需保存会话类目可用性投影：`sessionId`、`catalogVersion`、`capabilityState`、`capabilityRevision`、`capabilityFingerprint`、`checkedAt`、`supportedLeafIds` 与 `failureCode`。它独立于既有会话登录状态，且由服务端持久化。

同行目标保存 `canonicalPlatformUid`，并对未删除目标建立 partial unique index。展示名称仅供展示：同名不同 UID 允许；同 UID（不论输入写法、名称或目标类型）只允许一个有效目标。终端与插件不保存服务端目标分类真相；它们只上报本机页面证据。

### 2.5 刷新与版本规则

- 终端确认结果立即写回服务端；
- 创建抽屉打开时刷新一次，打开期间每 10 秒只刷新会话摘要（登录/能力状态、协议、目录版本、能力版本与可用叶子数）；不得复用整个同行看板的 `load()`；
- 用户选中会话后才请求该会话的目录交集。目录缓存 key 为 `catalogVersion`，会话权限缓存 key 为 `sessionId + capabilityRevision`；任一版本变化即失效当前叶子和草稿；
- 用户提交时验证目录版本与会话权限版本；失效返回明确的版本过期错误，草稿不丢失，但必须重选平台类目；
- 不引入 WebSocket 状态机。

### 2.6 视觉与可访问性

- 桌面：一个“选择抖店平台类目”入口，按实际节点深度打开并列级联面板；
- 窄屏：逐层列表，保留面包屑与返回上一级；
- 键盘：方向键/Enter 选择、Esc 关闭；
- 保留现有同行目标表格和右侧创建抽屉，不新建“类目管理中心”；
- 目标列表新增“平台类目”“内部细分”列，分析页使用平台类目路径筛选。

### 2.7 迁移与清理

本轮不兼容旧同行分类。切换走一次性 maintenance/cutover，不提供 Web 清理接口：

1. `--dry-run` 先输出旧目标、任务、事件、证据、访问账号分类等每张表计数；正式执行必须显式传入 `--confirm`；
2. 进入 maintenance/cutover，阻止新目标创建与新任务领取；
3. 取消或等待 `claimed/running` 的旧任务；清理期间到达的 completion 必须返回 `retired/cutover` 终态且不得重试；
4. 在一个事务内删除旧同行 run events、evidence、runs、targets、旧分类配置；必要时先清空会话/目标上遗留的 `access_account_id` 引用；
5. 提交后解除维护状态。任一步失败整体回滚。

保留：

- 终端本机抖店登录会话；
- 其他业务模块的数据。

不猜测旧文本应映射到哪个平台节点。清理后由用户按新流程重新创建同行目标。

## 3. 对外契约

### 3.1 终端 → 服务端

终端在插件从真实页面取得证据后，复用并升级 `POST /sessions/:id/validation` 为 protocol v3 的单一原子确认请求。精选联盟页面不要求提供平台版本号：服务端只接受归一化节点，按稳定排序后的完整目录计算 `catalogVersion`，禁止终端自行声明版本。

```json
{
  "protocolVersion": 3,
  "terminalRevision": 18,
  "confirmationAttemptId": "uuid",
  "loginEvidence": { "state": "ready_page" },
  "catalogSnapshot": {
    "source": "buyin_daren_square",
    "nodes": [{ "id": "string", "parentId": null, "name": "string", "level": 1 }]
  },
  "capabilitySnapshot": {
    "source": "compass_rank_talent",
    "state": "category_confirmed",
    "supportedLeafIds": ["leaf-id"],
    "checkedAt": "ISO-8601"
  }
}
```

- 不传 Cookie、原始 DOM、原始平台响应或其他敏感原始页面数据；服务端限制节点、字符串和 payload 大小，只保存归一化后的目录节点与范围叶子 ID；
- `terminalRevision` 小于已存值时返回 `stale` 且不写库；相同 revision、相同内容幂等返回；相同 revision、不同内容返回 `409 confirmation_conflict`；
- 只有 `ready_page + category_confirmed + supportedLeafIds.length > 0` 才得到 `isReady: true`；目录/权限失败以独立 capability 状态和错误码保存，绝不改写为 `needs_login`；
- v2 是明确的 `NEEDS_UPGRADE`，不做静默兼容或自动降级。

### 3.2 服务端 → Web

- `GET /sessions` 返回轻量会话摘要；创建抽屉轮询该接口，不返回完整目录树；
- 会话选中后按需返回统一目录与该会话可用叶子交集；
- 校验目标创建请求中的会话、叶子节点、目录版本和 capability revision；
- 账号候选解析接口只返回可供用户选择的 canonical UID 与展示信息；创建/更新接口保存 canonical UID，并将数据库唯一冲突映射为“该实际账号已有目标，请编辑已有目标”；
- 返回可区分的错误：`session_not_ready`、`category_unavailable`、`category_catalog_stale`、`login_required`。

### 3.3 服务端 → 插件

- 任务只包含同行目标、目标类型、会话身份和执行所需的页面信息；
- 不下发平台类目 DOM 筛选指令。

## 4. 实施顺序

0. **页面探测（已通过）**：真实已登录页面确认精选联盟 `square/filter` 返回完整稳定目录编码，电商罗盘 `rank-talent` 的 `data-path-key` 表示店铺范围，且同路径编码交叉验证一致。适配器分别读取前者的目录快照与后者的范围证据；若后续出现未知 ID 或父路径不一致，停止确认、记录失败，禁止猜测或手工建目录；
1. **领域与数据迁移**：在既有 `competitor-collection` 模块内新增版本化目录、持久化 capability projection、canonical UID 和 active-target partial unique index；不建独立类目服务、队列或 WebSocket；
2. **服务端 v3 栅栏**：实现原子确认事务、revision/attempt 幂等规则、轻量摘要与按需目录 DTO、创建目标的版本/权限/唯一性校验、maintenance/cutover 栅栏；
3. **终端与插件 v3**：终端接收插件页面证据并一次性上报 v3；插件只探测/序列化白名单证据；任一端旧于 v3 明确显示需要更新，不无限重试；
4. **Web**：收敛 `collectionSessionReadiness(session)` 与单一 `platformCategory` model；替换旧自由文本表单、候选账号选择、类别级联、摘要轮询、目录缓存和草稿失效；
5. **发布准备**：先产出并验证 v3 终端安装包与插件压缩包，再进入维护窗口部署服务端、迁移与清库；
6. **重确认与验收**：所有保留会话重新确认登录/能力，重新创建同行目标，运行真实任务验收；失败时整体回滚 v3 代码和数据库快照，不保留 v2 混跑。

## 5. 验收门禁

必须同时通过以下五层门禁，任一失败不得上线：

| 层级 | 必测内容 |
| --- | --- |
| Domain 单测 | v3 格式/大小/重复节点、状态与错误码、canonical UID 归一化 |
| Repository/Service 集成 | 原子确认、乱序 revision、同 revision 冲突、v2 拒绝、partial unique index、cutover 整体回滚 |
| Native Host ↔ 插件契约 | v3 消息的真实序列化与错误回传，不以源码字符串检查替代 |
| Web 测试 | 路径选择、五种会话状态、目录/能力版本失效、草稿保留与唯一目标提示 |
| 真实验收 | Electron + 最新终端 + 最新插件 + 实际已登录抖店页面 |

真实链路还必须完成：

1. 终端新建抖店登录会话并完成登录；
2. 自动确认登录与可用类目；
3. Web 显示该会话与可选叶子类目；
4. 用一个叶子节点创建同行目标；
5. 发布达人与企业任一真实采集任务，验证类目只影响归属和权限校验，不驱动页面筛选；
6. 验证无类目、确认中、登录失效、目录过期四类状态不会被误报为“需要登录”。

## 6. 需要同步更新的文档

- `docs/modules/competitor-collection.md`
- `docs/plans/2026-08-05-competitor-collection-web-simplification.md`
- `design.md` 中 `COMPETITOR-01` 与相关分析筛选说明

旧方案中“暂不建立 session_categories”的决定应标为已被本方案替代；这里新增的是会话可用性投影，不是恢复访问账号或把会话业务化。

## 7. 失败模式与验收映射

| 失败模式 | 服务端终态 | Web 行为 | 覆盖门禁 |
| --- | --- | --- | --- |
| 旧 revision 延迟回报 | `stale`，不写库 | 保留最新确认结果 | Repository/Service 集成 |
| 同 revision 内容冲突 | `confirmation_conflict` | 显示可恢复错误，不降级登录态 | Repository/Service 集成 |
| 已登录但类目不可读/无权限 | 独立 `capabilityState/failureCode` | 不显示“需要登录” | Domain、Web、真实验收 |
| 目录更新或权限变化 | 版本不匹配 | 草稿保留但强制重选叶子 | Web、Service 集成 |
| 同一实际账号重复创建 | 业务冲突 | 跳转/提示编辑已有目标 | Domain、数据库集成、Web |
| cutover 期间旧任务回传 | `retired/cutover`，不重试 | 不恢复旧目标或证据 | PostgreSQL 迁移/集成 |
| 终端或插件仍为 v2 | `NEEDS_UPGRADE` | 明确更新提示，不循环验证 | Native 契约、真实验收 |

## 8. 不在本轮范围内

- 按平台类目操作精选联盟或电商罗盘 DOM；
- 新建独立类目微服务、队列、WebSocket 或“类目管理中心”；
- 兼容旧的同行目标分类文本；
- 保存 Cookie、原始页面响应或用展示名称充当身份。

## GSTACK REVIEW REPORT

| 项目 | 结论 |
| --- | --- |
| Scope Challenge | 保持在既有 `competitor-collection` 模块；目录与 capability projection 不拆成新服务/队列/WebSocket。 |
| Architecture Review | 终端/插件通过同一 v3 原子确认上报；服务端以 revision、attempt、登录和能力双投影为唯一事实。 |
| Code Quality Review | canonical UID 取代名称/自由文本身份；活跃目标唯一；前端收敛单一 readiness 与 category model。 |
| Test Review | 落实 domain、service/repository、native-host↔插件、Web、真实 Electron 五层门禁。 |
| Performance Review | 抽屉 10 秒轮询仅拉会话摘要；目录按会话选中与版本缓存按需获取。 |
| Outside Voice | 独立工程审查识别并已纳入：乱序确认 P0、cutover 竞态 P0，以及身份、目录来源、能力缓存、发布顺序、状态持久化 P1。 |
| Verdict | **PASS WITH REVISIONS APPLIED**：真实页面探测已通过；可按 v3/cutover 发布顺序进入实施。 |

NO UNRESOLVED DECISIONS
