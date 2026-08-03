# 同行采集目标架构 — 阶段 1 实施计划（领域与安全基础）

更新日期：2026-07-25（实施完成，待部署）
状态：代码完成，875 测试全过
依据：docs/designs/competitor-collection-target-architecture.md §12.1

> 2026-08-03 更新：原 D2 `X-Internal-Token` 写入保护已撤销。当前小范围内部使用暂不设应用层令牌；公网写入边界待 VPN / Tailscale 接入后在网络层统一恢复。本计划中关于该令牌的描述仅保留为历史记录。

## 阶段范围

v1 执行路径禁用、受控 Outcome、真实账号身份 hash、最小 Web 写权限。
本阶段不改：SLA 队列、事件时间线、dashboard 读模型、adapter 拆分（阶段 2-4）。

## 现状调研结论（2026-07-25 实测）

| 项 | 现状 | 差距 |
|---|---|---|
| 域层状态机 | `src/domain/competitor-collection.js` 已有 RUN_TRANSITIONS / ERROR_CATALOG / assertRunTransition | 缺 outcome 语义（records/no_data）与 outcome 目录 |
| run 完成 | `completeRun` 只有"成功"一种；找不到目标/暂无数据走 `failRun(TARGET_NOT_FOUND)` → failed | "无数据"被伪装成失败，违反设计 §1.2 |
| 身份指纹 | 插件算的是 `sha256("doudian-access-account:"+accountId)` 伪指纹（background.js:631）；服务端 `ensureCollectionAccountFingerprint` 已支持比对 | 指纹不是从真实登录身份推导，违反设计 §1.3 |
| v1 链路 | collector `/v1/sources`、`/v1/tasks/next|complete|fail`（collector-runtime.js:503-572）；server `competitor_scrape_runs` + repository（competitor-repository.js:199-285） | 仍可领取/创建，未禁用 |
| Web 权限 | `/api/competitors*` 全部端点无鉴权，服务监听公网 27890 | 违反设计 §1.4；前端有统一 `request()` 封装（api.js:8）便于注入 token |
| 设备端点 | claim/complete/fail/progress/validation 已有 `requireAuthorizedSessionContext` 设备凭据校验 | 无需动 |

## 实施项

### A. 受控 Outcome（"无数据"成为成功结果）✅ 已完成

- [x] A1 `src/domain/competitor-collection.js`：OUTCOME/SNAPSHOT_STATE 目录 + `normalizeRunCompletion()` + `outcomeForFailure()`；不识别 code → `adapter_unclassified_failure`
- [x] A2 迁移：`competitor_collection_runs.outcome` 新列（snapshot_state 已存在）+ 存量按状态回填
- [x] A3 `competitor-collection-repository.js`：complete/fail 持久化 outcome/snapshot_state
- [x] A4 `competitor-collection-service.js`：completeRun 走归一化（snapshotState 也可从 resultSnapshot 透传），no_data 跳过投影；failRun 写入 outcome
- [x] A5 插件 background.js：`search_empty`/`search_mismatch`/`target_not_found` → `collectorBuyinNoDataSnapshot`（snapshotState=no_data + noDataReason），走 complete 而非 fail
- [x] A6 前端运行证据：说明列显示 noDataReason / "平台正常响应，暂无数据"

### B. 真实账号身份 hash ✅ 代码完成（待真实浏览器冒烟）

- [x] B1 `content-script.js`：`collectDoudianAccountIdentity()`（state script JSON 键 + DOM 选择器多策略，仅返回标准化文本+受限诊断）+ `COLLECT_DOUDIAN_IDENTITY` 消息
- [x] B2 `background.js`：绑定时先读页面真实身份，`sha256("doudian-real-identity:"+身份)`；读不到身份则拒绝绑定并提示
- [x] B3 服务端无需改（ensureCollectionAccountFingerprint 已比对）
- [x] B3+ 迁移：pgcrypto 条件清旧伪指纹（只清 `sha256("doudian-access-account:"+id)` 匹配行，幂等）— 生产库已验证两账号均匹配
- [ ] B4 待用户冒烟：已登录独立会话里执行一次绑定，确认选择器命中真实店铺身份

### C. v1 执行链路禁用 ✅ 已完成

- [x] C1-C3 collector-runtime：`v1ExecutionEnabled`（env `COMPETITOR_V1_EXECUTION=on` 可回滚，默认关）；registerSource 拒绝（collector_runtime_v1_disabled）、takeNextTask 返回空、poll 不再为 v1 source 领取
- [x] C2 服务端 `competitor_scrape_runs` 创建入口确认已无调用方（死代码，Phase 5 删除）
- [x] C4 测试：`collector-runtime.test.js` 新增「v1 默认关闭：注册拒绝、领取为空」；旧 v1 用例显式开 gate

### D. 最小 Web 写权限 ✅ 已完成

- [x] D1 config：`INTERNAL_WRITE_TOKEN`（空值=灰度不强制）
- [x] D2 `src/routes/middleware/internal-write-token.js`：mutating 方法要求 X-Internal-Token；设备端点（runs/claim、complete/fail/progress、sessions 注册/验证/retire、maintenance）与 /import 豁免；挂到 `/api/competitors`
- [x] D3 前端 `api.js`：mutating 请求自动带 localStorage token；401 时 prompt 一次存 token 重试
- [x] D4 测试：`test/internal-write-token.test.js`（读放行/设备豁免/无 token 401/错 token 401/对 token 放行/灰度）

## 实施顺序与验证

1. A（域层 → 迁移 → 服务端 → 插件映射 → 前端展示）→ `npm test` + 新增 outcome 用例
2. C（gate + 封入口）→ 测试 v1 领取被拒
3. D（中间件 + 前端注入）→ 冒烟脚本
4. B（插件身份读取）→ 需用户真实会话冒烟，放最后
5. 全部通过 → commit → deploy.sh（迁移自动跑）→ 生产验证

## 部署后待办（用户配合）

1. **重新加载采集插件**（chrome://extensions → 刷新），否则 douyinAccountId / no_data / 身份读取不上传
2. **重新绑定同行采集会话**：指纹算法已切换，旧伪指纹会被迁移清空，需在插件里重新绑定一次写入真实身份指纹
3. **配置 INTERNAL_WRITE_TOKEN**：VPS `/opt/table-extraction-shared/.env` 加 `INTERNAL_WRITE_TOKEN=<随机串>` 后重启 app；首次在工作台写操作时按提示输入同一串（存 localStorage）

## 风险与开放问题

- B 的真实身份选择器在未接真实页面前是猜测，可能需要 1-2 轮迭代（冒烟时带上诊断输出）
- D 的 token 下发：VPS `/opt/table-extraction-shared/.env` 需手动加 `INTERNAL_WRITE_TOKEN`，部署前备好
- v1 若还有在跑的存量任务，gate 只挡新领取，不打断进行中任务
- 计划变更记录：实施中发现与本文冲突时直接改本文并注明日期

## 2026-07-25 实施偏差记录

- snapshot_state 列已存在（历史迁移），A2 改为只加 outcome 列
- 插件到服务端的链路不改协议：snapshotState 放入 resultSnapshot 透传（repository 原有 fallback 支持）
- v1 禁用点最终落在 collector-runtime（唯一咽喉），未动 native-host/插件

## 2026-07-25 eng-review 修复（同日部署）

自审 + 外部审查合并出 3 个 Critical + 3 个 Major，全部修复：

- **C1 名称究底跨达人身份劫持**：upsertProfile 名称匹配加抖音号冲突防护（任一侧未知可桥接，双方已知且不同禁止合并）；INSERT 捕获 23505 → 409 PROFILE_DOUYIN_CONFLICT
- **C2 迁移安全**：删除分钟级去重（会误删断播重开的真实场次）；同名合并加抖音号冲突跳过 + canonical 优先持抖音号行 + 无重复组快速跳过 + keyword 合并输出字典序稳定 + BTRIM 分组；生产库事务内演练+回滚验证通过
- **C3 maintenance 凭据**：`/collection/maintenance/*` 移出 guard 豁免表（端点本身无设备凭据，此前公网可调）
- **M2 身份读取**：DOM 优先（原 state 优先）；键收窄去 nickname/anchor_name（会抓到同行达人名字）；per-installation salt（chrome.storage 随机生成）加入指纹哈希；标准化加 case-fold
- **M3 aweme_id**：douyin_account_id 回退链移除（抖音语义为作品 ID），迁移回填同步移除
- **M5 outcome 边角**：missed 终态 outcome 强制 failed（不再 retryable）；normalizeRunCompletion 去掉未持久化的 outcomeMessage；missed 回填不写 parse_failed 假证据
- 遗留进阶段 2：projection_status 事件化（设计 §5.1）、upsert 并发事务化、迁移 PG 集成测试框架、前端 token 401 UX

新增测试：同名不同抖音号禁止合并、maintenance 必须持令牌、outcome 词表（未知 code/完成态 409/retryable 映射）。
