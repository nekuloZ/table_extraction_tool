# 评论分析与快捷回复

更新日期：2026-08-11

## 1. 模块职责

本模块管理运营话术库，并对粘贴或导入的直播评论语料做本地匹配、覆盖率分析和待升级话术整理。

只负责：

- 维护 `reply` 和 `manual_zone` 两类快捷回复条目。
- 将百应直播中控台 Markdown 评论文本解析为观众消息，并跳过指定商家标识的发言。
- 按优先级和关键词匹配，统计覆盖、无匹配、撞车和人工禁发区。
- 保存无匹配/答错样本，供运营导出 Markdown 后升级话术库。

不负责：

- 持久化原始直播评论流或替代评论采集插件。
- 自动向直播间发送回复、调用外部大模型或承诺匹配结果必然正确。
- 将 `manual_zone` 当作可自动发送的话术。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 |
| 页面入口 | `/comment-analysis` |
| API 前缀 | `/api/quick-replies` |
| Primary action | 粘贴单条/整场评论，匹配话术并沉淀无匹配问题 |

页面包含“快捷回复、评论分析、话术库、待升级话术”四个 tab。评论分析输入支持 `.md` / `.txt` 文件或粘贴文本；本模块当前不通过 HTTP 接口自动读取原始评论语料。

## 3. 核心规则

- 匹配器按 `priority` 升序和 `id` 升序遍历，使用关键词子串匹配；第一个命中项是最佳匹配，多个命中记录为撞车。
- 仅问题型文本进入覆盖率统计。`manual_zone` 命中计入人工处理，不计入自动覆盖。
- 话术库 `kind` 只能为 `reply` 或 `manual_zone`；类别必填且最长 50 字，关键词去重后必须为 1–50 个、每个最长 50 字，回复文本最长 2000 字。
- 新条目未指定优先级时，取同类条目当前最大优先级加一；同类条目共享关键词仅产生 warning，不阻止保存。
- 无匹配日志文本上限 2 KiB；`wrong_match` 必须关联已有话术条目，普通无匹配无需关联。
- “导出给 AI 升级”只在浏览器生成 Markdown，不会自动改写话术库。

## 4. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/CommentAnalysisView.jsx` | tab、话术库和待升级日志的加载编排 |
| 前端匹配 | `frontend/dashboard/src/comment-analysis/commentMatcher.js` | 评论解析、问题识别、优先级匹配和覆盖统计 |
| 前端组件 | `frontend/dashboard/src/comment-analysis/components/*` | 单条回复、批量分析、话术编辑与日志导出 |
| route | `src/routes/quick-replies.js` | 话术与日志 CRUD HTTP 边界 |
| service | `src/services/quick-reply-service.js` | 输入校验、默认优先级、关键词 warning 和日志规则 |
| repository | `src/db/repositories/quick-reply-repository.js` | `quick_replies` 与 `quick_reply_no_match_logs` SQL |
| 评论采集 | `extensions/qianchuan-material-capture/live-comment-*` | 原始评论采集，独立于本模块的语料导入与话术管理 |

## 5. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/quick-replies` | 查询或创建话术条目；GET 可按 `enabled` 过滤 |
| PUT / DELETE | `/api/quick-replies/:id` | 局部更新或删除话术条目 |
| GET / POST | `/api/quick-replies/no-match-log` | 查询或记录无匹配/答错样本 |
| DELETE | `/api/quick-replies/no-match-log/:id` | 删除待升级样本 |

完整接口约定见[API 契约](../api-contract.md#9-快捷回复与协作事件)。

## 6. 测试

```powershell
node --test test\comment-analysis-matcher.test.js test\comment-analysis-frontend-contract.test.js
node --test test\quick-replies-route.test.js
```

涉及评论采集桥接时，再运行 `test\live-comment-capture-contract.test.js` 和 `test\live-comment-store.test.js`。

## 7. 新功能添加指南

1. 新匹配规则先在 `commentMatcher.js` 建立纯函数测试，不把优先级和关键词逻辑写进 JSX。
2. 新话术字段先确认是否影响匹配、日志或仅影响展示；同步 service 校验、repository 和 API。
3. 自动发送、原始语料存储或外部 AI 调用属于新边界，必须先单独定义授权、审计、失败恢复和回滚，不能复用当前“导出 Markdown”流程假装已实现。

## 8. 已知风险

- 关键词匹配是子串规则，不能理解同义表达、上下文或事实正确性；人工禁发区仍需运营判断。
- 评论采集到分析页的自动交接、原始语料保留期限和真实直播数据样本：`unknown`，本轮未运行浏览器采集链路。
