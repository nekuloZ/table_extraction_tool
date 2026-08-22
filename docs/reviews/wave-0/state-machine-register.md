# 状态机登记表

更新日期：2026-08-11<br>
规则：本表只登记当前已找到的状态证据。`unknown` 不等于“没有状态机”，而是必须在所属 Wave 通过代码冷读确认。

| 模块 | 当前状态或状态代理 | 当前写入者 / 存储 | 事件入口 | 证据 | 验证状态 |
| --- | --- | --- | --- | --- | --- |
| 排班与中控 | 排班锁定、修订与中控人工调整 | `schedule-repository` / PostgreSQL | `/api/schedules/*` | `api-contract.md`、`control-shift-service.js` | W1 `unknown` |
| 主播管理 | `isActive`、删除/历史引用语义 | `schedule-repository` / PostgreSQL | `/api/schedules/streamers` | `api-contract.md` | W1 `unknown` |
| 直播数据单 | 文档记录 `pending`、上传、确认、未开播、重置等 | 直播数据单 repository / PostgreSQL | `live-data-sheets` route | `architecture.md`、`api-contract.md` | W2 `unknown` |
| 千川数据单 | 文档记录上传、确认、重置、接播状态 | 千川数据单 repository / PostgreSQL | `qianchuan-data-sheets` route | `api-contract.md` | W2 `unknown` |
| 浏览器会话与设备 | 容器、设备授权、连接、租约、迁移、退役 | browser session repository / PostgreSQL 与本机代理 | browser-session routes、Native Host、插件 | `api-contract.md` | W3 `unknown` |
| 截图/OCR/自动上传 | 快照、OCR、上传和数据单挂载状态 | snapshot/capture repositories 与 R2 | snapshots、capture、auto-upload routes | `architecture.md` | W4 `unknown` |
| 千川素材 | task、token、batch、tab、item、窗口 | qianchuan material repository / PostgreSQL | materials route、插件上传 | `api-contract.md` | W5 `unknown` |
| 千川计划 | 计划的持久状态尚未确认 | qianchuan plan repository / PostgreSQL | `qianchuan-plans` route | route/service/domain/repository/view 均存在 | pending scope |
| 数据对比 | 无已确认持久状态机；存在 loading/empty/error/partial 投影 | 前端 view/model 与只读查询 | comparison routes / views | `architecture.md` | W6 `unknown` |
| 评论与快捷回复 | cursor、本机存储、导出、规则/回复库状态 | 插件本机 store 与 quick reply repository | 插件、quick replies route | `live-comment-capture.md` | W7 `unknown` |
| 协作事件与审计 | 实时事件与审计保留规则尚未确认 | collaboration audit repository / event hub | collaboration events route、service mutation | 代码入口与测试存在 | pending scope |
