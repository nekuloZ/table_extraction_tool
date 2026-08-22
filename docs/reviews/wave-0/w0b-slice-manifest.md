# Wave 0.b Delivery Slice Manifest

冻结日期：2026-08-11<br>
状态：`completed`

## 目标

以现有源码为证据，消除共享入口、架构、API、插件与测试文档中的已确认漂移；不修改业务代码、数据库 schema、API 行为或插件协议。

## 评审目标与改造判断

审完后必须形成“哪些复用、哪些替换、哪些删除”的实施方案，不为旧设计叠加兼容补丁；以数据不丢失和当前需求为先，只有职责、数据所有权和失败语义仍正确的能力才复用。

## 切片拆分

Wave 0.b 的初始候选范围超过单次 Delivery Slice 的 8 个文件上限，按文档责任拆分，避免把互不相关的基础模块文档与共享契约混在同一次交付中。

| 切片 | 修改目标 | 状态 |
| --- | --- | --- |
| 0.b.1 | `AGENTS.md`、`docs/README.md`、`docs/architecture.md`、`docs/testing.md`、`docs/api-contract.md`、`docs/plugin-contract.md`、`docs/api-ports-and-agent-integration.md` | `completed` |
| 0.b.2 | 浏览器会话与终端、数据单生命周期、数据库与 migration、前端基础设施模块文档 | `completed` |
| 0.b.3.1 | 千川计划、评论分析与快捷回复、协作事件与审计的缺失模块文档及入口 | `completed` |
| 0.b.3.2 | `live-comment-capture`、`capture-and-snapshots`、`qianchuan-materials` 既有模块文档的范围补齐 | `completed` |

> D-W0-002 已在本切片完成后确认：`qianchuan-materials` 与 `comment-analysis-and-quick-replies` 的文档交付只保留为源码快照，不构成业务架构级 Review 完成。二者待开发完成后另行冻结 Delivery Slice。

## 0.b.1 冻结文件

1. `AGENTS.md`
2. `docs/README.md`
3. `docs/architecture.md`
4. `docs/testing.md`
5. `docs/api-contract.md`
6. `docs/plugin-contract.md`
7. `docs/api-ports-and-agent-integration.md`

本 manifest 只登记本切片边界；它不计入业务文件上限。

## 已知校验点

- 当前 dashboard 路径与构建命令是 `frontend/dashboard` 和 `npm run build:dashboard`，旧 `frontend/comparison` / `build:comparison` 表述不得保留。
- `server.js` 已注册千川计划、协作事件、直播监控；文档应覆盖这些已确认入口。
- `package.json` 目前只提供同行采集的 PostgreSQL gate；通用 PostgreSQL gate 是 Wave 0.c 的待交付项，文档不得提前声明其已存在。
- 插件 `manifest.json` 版本为 `0.2.23`；仅在源码证据显示漂移时修改插件契约正文。

## 0.b.1 交付证据

- 已校正共享入口中的旧 worktree、`frontend/comparison` 与 `build:comparison` 指向。
- 已将 `qianchuan-plans`、`capture`、`capture-lab`、`live-monitor`、`quick-replies` 与 `/api/events` 补入共享 API、架构和测试文档。
- 已核对 `docs/plugin-contract.md` 与扩展 `manifest.json` 的 `0.2.23` 版本和当前责任边界；未发现可由本切片确认的正文漂移，因此未修改该文件。
- 验证：32 个目标测试通过；文档修改文件通过严格 UTF-8 与链接目标检查。

## 0.b.2 冻结文件

1. `docs/README.md`
2. `docs/reviews/wave-0/README.md`
3. `docs/reviews/wave-0/module-coverage-matrix.md`
4. `docs/modules/browser-session-and-terminal.md`
5. `docs/modules/sheet-lifecycle.md`
6. `docs/modules/database-and-migrations.md`
7. `docs/modules/frontend-foundation.md`

本切片只补齐基础设施模块边界、可复现验证及其文档入口；审查基线和覆盖矩阵只回写已完成的文档状态。其他共享入口文件和业务模块文档留在各自切片，避免重复维护同一规则。

## 0.b.2 交付证据

- 已新增浏览器会话与终端、共享数据单生命周期、数据库与 migration、仪表盘前端基础设施四份模块文档，并从文档入口可达。
- 已将四份文档的创建状态写回覆盖矩阵；审查基线已反映 0.b.2 完成、W5/W8 的已确认归属和剩余 0.b.3/0.c。
- 未接触 `src/`、`frontend/`、`extensions/`、`desktop/`、`test/` 或数据库 schema。
- 验证：220 个浏览器会话、终端、数据单、迁移和前端目标测试通过；7 个切片文档通过严格 UTF-8（无 BOM）、内部链接、范围、矩阵和路由计数检查。

## 0.b.3.1 冻结文件

1. `docs/README.md`
2. `docs/reviews/wave-0/README.md`
3. `docs/reviews/wave-0/module-coverage-matrix.md`
4. `docs/modules/qianchuan-plans.md`
5. `docs/modules/comment-analysis-and-quick-replies.md`
6. `docs/modules/collaboration-and-audit.md`

本切片只创建缺失模块文档、导航入口和覆盖状态；不修订既有采集模块文档，不修改 API、插件、数据库或业务代码。

## 0.b.3.1 交付证据

- 已新增千川计划登记、评论分析与快捷回复、协作事件与审计三份模块文档，并从 `docs/README.md` 可达。
- 覆盖矩阵已将 W5 计划登记、W7 评论分析与快捷回复、W8 协作事件与审计回写为 `created（0.b.3.1）`；采集与快照、直播评论采集、千川素材仍明确保留给 0.b.3.2。
- 文档明确区分本地登记与千川平台操作、导入语料与插件原始评论、SSE 通知与事件溯源；未确认的线上接入、权限及运行行为均保留为 `unknown`。
- 验证：28 个千川计划、评论匹配/前端契约、快捷回复路由和协作实时目标测试通过；8 个涉及文档通过严格 UTF-8（无 BOM）、范围/切片/矩阵一致性与 `git diff --check` 校验。

## 0.b.3.2 冻结文件

1. `docs/reviews/wave-0/README.md`
2. `docs/reviews/wave-0/module-coverage-matrix.md`
3. `docs/modules/live-comment-capture.md`
4. `docs/modules/capture-and-snapshots.md`
5. `docs/modules/qianchuan-materials.md`

本切片只回写三份既有采集模块文档的源码证据、协议边界与待复验项；审查基线和覆盖矩阵只回写已完成状态。不会修改 `src/`、`frontend/`、`extensions/`、`desktop/`、`test/` 或数据库文件。

## 0.b.3.2 交付证据

- 已将直播评论采集与评论分析的交接明确为本机导出后的手工文件输入；未发现服务端评论上传 API，相关长期平台行为保留为 `unknown`。
- 已将截图 / OCR、Capture Lab、短期 token 与注册执行器四类输入边界写回文档；Capture Lab 的 multipart 图片未被当前 service 建立为截图资产关联，不能表述为已持久化。
- 已将素材模块的短期 token、手工导入与注册执行器路径分开记录，并标明共享调度与素材业务状态的收敛语义尚待 W5 复验。
- 验证：82 个直播评论、截图 / OCR / R2、采集执行器 / Capture Lab、千川素材及前端契约目标测试通过；切片文档通过严格 UTF-8（无 BOM）、范围/状态一致性与 `git diff --check` 校验。

## 排除项

- 不新建模块文档；模块文档由 0.b.2、0.b.3 负责。
- 不修改任一 `src/`、`frontend/`、`extensions/`、`desktop/`、`test/` 或数据库文件。
- 不把 `unknown` 的运行时、权限或部署结论表述为已确认事实。
