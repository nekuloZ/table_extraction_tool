# 主播全生命周期：T2a 品字段读取与资格规则

日期：2026-09-22；状态 `T2A_READ_RULES_LOCAL_VERIFIED`，整体 `in_progress`。这是 T2 的基础子批，不是全部候选/保存规则已实现，不可单独发布。

## 基线与边界

独立树 `.runtime/streamer-lifecycle-20260922`，分支 `codex/streamer-lifecycle-20260922`，起点仍为 `131d1585da3e1971104e302efdd72f7a41bd4e8f`，保留上批 T1 未提交修改。本批按 executing-plans 顺序执行，没有新增任务树/代理，没有改根旧分支业务代码。未生产访问或写入，未部署。

核对发现旧 `roomIds` 同时用于排班资格、历史回显与发送配置，不能全局替换；本次先完成读取及规则，后续一次接通全部调用方。也检查了房间保存返回值，补齐品字段防止保存后与重读不一致。

## 本批 9 个文件

1. `src/domain/streamer-product-eligibility.js`：仅新排班用的纯资格规则；稳定 ID、明确录用与品集合匹配，拒绝空品/未知状态/非法 ID，不按名字或旧房间推断，不修改输入。
2. `test/fixtures/streamer-product-eligibility.json`：17 个可供两个运行环境复用的契约样本；当前尚未执行前端实现。
3. `test/streamer-product-eligibility.test.js`：17 个样本及非法 ID/序列化共 19 项测试。
4. `src/db/repositories/schedule-streamer-repository.js`：所有现有列表/详情/ID/名称入口复用同一 projection，联查 `products`；不隐藏归档。
5. `src/db/repositories/schedule-repository.js`：房间列表/名称/ID 查询以及既有保存 RETURNING 加品 ID/字典名称；不改本次写入参数或资格规则。
6. `src/db/repositories/schedule-readiness-repository.js`：仅追加 room product / streamer product / 原阶段证据，现有 readiness 判定未切换。
7. `src/services/schedule-service.js`：序列化追加 `productIds/products`、`productId`，已映射房间展示字典名称；未映射仍可显示旧文本但不把它当 ID。旧 room 字段保留。
8. `test/schedule-service.test.js`：仅同步精确响应断言的新增字段，保留原断言。
9. `scripts/verify-streamer-lifecycle-postgres.js`：在 T1 原有十组真实测试上增加四组；没有新造测试平台。

## 实际验证

- 最初运行新增测试时缺实现模块，`MODULE_NOT_FOUND`；它是新增功能未实现，不是线上缺陷复现。
- 定向联合首轮 117 项中 115 通过，两处完整响应预期缺新字段；同步期望后 117/117。
- 扩大到全部 `test/schedule*.test.js` 与 `test/streamer*.test.js`，最终复跑 **435/435，0 失败、0 跳过**，日志 `.runtime/streamer-t2a-regression.log`。
- `node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-postgres.js`：先 13 组通过，保存回执补齐后最终 **14 组通过**；报告 `.runtime/streamer-product-mapping-ebe20435-a064-4d20-b6c7-b4899f4bdb4e.json`。原 T1 全部十组仍通过，合成 42 主播/5 房间/2 品不是正式映射已执行。
- 新 PG 场景真实执行列表、名称/ID 查询及序列化，验证品 ID 与名称相符、26 个归档仍在历史读取中、空集合不按旧房间自动补品、字典改名读到新名称、既有保存回执身份不丢；精确比较历史排班及截图不变。主播列表品关联 1 次 SQL、房间列表 1 次、readiness 上下文 4 次，证明没有应用层逐条追加查询，不等于大数据性能压测。
- `git diff --check` 通过；任务树累计 17 个变动文件 UTF-8 无 BOM 检查通过。未做全量 npm test、构建、实际 HTTP/浏览器或线上业务验收。

## 剩余任务

1. T2b 在配置独占/排班共享事务锁内统一最新资格读取，接新建/修改/复制/导入/批量及旧 fallback，处理改品新增未来冲突；全入口必须核对，不能只改当前主入口。
2. 前端候选与 readiness 复用规则、同一 JSON 样本；历史回显和发送配置的 roomIds 保持自身含义，不把资格套到实际数据单。
3. 按品创建/保存时处理旧非空 room_ids 约束和启动迁移，正式清单转换与源版本复核仍待完成；不会自动线上 apply。
4. T3–T7 的合作历程、草稿、实际工作量和详情按原计划继续，未新增工资或采集准入规则。

KISS/YAGNI：本模块小型纯规则，不新增查询接口或通用资格框架。DRY：复用现有 projection、序列化和 PG harness。SRP：SQL 读取、规则与展示序列化分开。规范文档只更新根 docs（仍受现有 ignore 规则影响），无本轮提交；最终交付前须收口文档与源码产物。
