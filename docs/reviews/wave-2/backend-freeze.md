# Wave 2 后端方案冻结清单

冻结日期：2026-08-15  
实施完成：2026-08-17  
状态：`backend_frozen_delivery_deployed_1.1.171`

发布验证：初始完整 Delivery 已部署 `1.1.163`（commit `5c104e1`）。后续仅包含已冻结合同 P0 缺陷的 `1.1.171`（release commit `0bc6351`）已于 2026-08-17 部署；生产 manifest、应用容器 `healthy` 和公开 `/health` 均通过。

## 冻结结论

Wave 2 的后端语义、数据所有权与交付 Gate 已冻结。前端设计可以重新组织任务路径和表达方式，但不得通过前端改动反向改变 API、数据库 schema、指标公式或数据单状态机。

## 已冻结的后端合同

- 插件自动上传是正常输入路径；自动输入只进入 `needs_review`，不静默覆盖已采用数据。
- OCR 仅在保留截图时供人工辅助补录；截图缺失时可使用带必填原因的 `manual_calculated` 候选。
- 插件、OCR 与人工核算都先形成不可变候选或版本，必须显式采用后才能确认数据单。
- 数据单身份只使用稳定 `sheetId` / 关联 ID；未归属插件输入保留在同领域队列中，不能按名称或时间猜测归属。
- 所有状态变更遵守 `expectedRevision`；冲突返回 `409 SHEET_REVISION_CONFLICT`，不自动重放或覆盖。
- 接播以前序完成为条件；历史、截图、输入和指标版本保留可追溯链路。

## 前端设计边界

- 可以：重排 `/live-data` 与 `/qianchuan-data` 的列表、详情、候选采用、错误反馈和证据可见性，以降低人工复核负担。
- 不可以：恢复已删除的人工 CRUD、把 OCR 表现为默认上传路径、把候选直接写为最终值、隐藏来源/版本/缺失原因，或为旧交互叠加兼容分支。
- 不在本轮：千川素材、直播素材数据、评论分析、插件运行时和直播异常监控重做。

## 变更例外

冻结后只有两类后端改动允许进入本发布包：

1. 已有 Gate 可复现的 P0 数据丢失或静默覆盖缺陷修复；
2. 前端接入已冻结合同所必需、且不改变数据语义的缺陷修复。

任何例外都必须补充对应 Gate 并单独说明原因。生产部署、生产读取切换和线上验证仍需单独授权。

## 实施收口与明确排除项（2026-08-17）

- Wave 2 已完成本地实现与 Gate，发布范围限于直播/千川数据单的生命周期、版本候选、自动插件输入、完整性与前端工作台。
- 不新增经营评分、均值、排名或浏览器计算；这些能力待 `/live-comparison` 定义事实源和口径后以只读方式复用。
- 旧直播异常监控仅移除前端入口，后端接口保留，后续独立重做；它不承担数据完整性结论。
- 直播模块·素材数据、千川素材、评论分析/快捷回复仍等待功能开发完成后，再分别建立独立 Review 与 Delivery Slice。

## 已批准的只读完整性合同

`GET /api/live-data-sheets?date=YYYY-MM-DD` 与
`GET /api/qianchuan-data-sheets?date=YYYY-MM-DD` 在原有响应上增加可选的
`data.integrity`，仅覆盖当前日的当前数据单，不改变任何写入、状态机或指标。

```json
{
  "state": "complete | partial | unavailable",
  "reasonCode": "INPUT_VERSION_REPOSITORY_UNAVAILABLE | INPUT_VERSION_READ_FAILED",
  "counts": {
    "missingInput": 0,
    "pendingCandidate": 0,
    "needsReview": 0,
    "waitingPredecessor": 0
  },
  "items": [
    {
      "sheetId": 123,
      "inputState": "confirmed | received | missing",
      "latestSourceType": "plugin | ocr | manual_calculated | null",
      "pendingCandidateCount": 0,
      "adoptedInputVersionId": 456,
      "waitingPredecessor": false,
      "needsReview": false
    }
  ]
}
```

- `state: unavailable` 时 `counts` 必为 `null`，前端只能显示“完整性暂不可用”与刷新入口，不能把未知折算为零或完整。
- 事实来自相同领域的 `sheet_input_versions` 批量查询；直播与千川不共享 owner 列、候选或指标值。
- `missingInput` 是输入尚未到达的只读事实；是否达到场次结束后 30 分钟的运营核对时点，由前端使用当前场次结束时间呈现，且不回写状态。
