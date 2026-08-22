# 后续待办

## P2：同行采集多电脑并行扩容策略

- **What：** 在 v2 单会话模型和 v1 清退稳定后，基于队列等待、每会话耗时与失败率，制定多个独立采集电脑/会话并行分配目标的策略。
- **Why：** 当前刻意保持单机串行以保证登录态和平台动作稳定；容量增长时需要用真实数据决定扩容，而不是提前引入并发复杂度。
- **Pros：** 可在需求出现时提升吞吐，且有明确的会话归属、SLA 和审计基础。
- **Cons：** 需要重新定义任务分配、账号限制、跨电脑重试和容量告警；错误实现会让任务在未知会话执行。
- **Context：** phase 4 将补齐跨端系统测试、租约恢复和 capability census；phase 5 清退 v1 后，先观察至少一个稳定周期的队列和失败率，再决定是否开始。
- **Effort estimate：** L（human）→ M（CC + gstack）。
- **Priority：** P2。
- **Depends on / blocked by：** 依赖 `docs/plans/2026-07-29-competitor-collection-phase4-modularity-and-verification.md` 与 `docs/plans/2026-07-29-competitor-collection-phase5-v1-retirement.md` 完成并稳定运行。

## P2：Web 身份与会话级角色权限

- **What：** 为工作台增加真实登录身份、老板/管理员与运营角色，并按会话归属限制管理和手动采集权限。
- **Why：** 本期选择内部 Web 共享操作，所有内部用户都可配置目标和发起任务；团队扩大或需要外网隔离时，这一边界不再足够。
- **Pros：** 老板可管理全部会话，运营默认只管理自己的会话；操作审计可归因到具体人员。
- **Cons：** 需要身份来源、会话中间件、权限模型和 HTTPS/外网访问安全设计，不能只加前端隐藏按钮。
- **Context：** 当前浏览器执行仍只由绑定电脑的插件和设备凭据完成，Web 永远不接触抖店 Cookie 或 Profile。先让会话、健康摘要与设备级审计稳定，再评估登录体系。
- **Effort estimate：** L（human）→ M（CC + gstack）。
- **Priority：** P2。
- **Depends on / blocked by：** 依赖本期同行采集会话重构上线，并明确未来的外网访问与公司身份来源。

## P2：同行采集备用会话自动切换

- **What：** 同一抖店账号允许指定主会话和备用会话；仅当主会话发生受控的终端离线/网络错误时，任务可切换一次到备用会话。
- **Why：** 目前多个采集电脑可绑定同一账号，但本期明确选择由人手动切换，避免把登录失效或页面权限问题悄悄隐藏掉。
- **Pros：** 在设备临时离线时提升每日 07:00 的采集成功率，减少老板或运营人工切换频率。
- **Cons：** 需要定义主备优先级、跨设备审计、切换次数、错误白名单和回滚语义；错误设计会造成任务在未知电脑执行。
- **Context：** 当前方案 `docs/plans/2026-07-20-competitor-collection-doudian-session-refactor-design.md` 已实现多会话手动选择、会话健康、设备级串行和明确的失败时间线。只有当这些数据稳定后，才评估自动切换。
- **Effort estimate：** L（human）→ M（CC + gstack）。
- **Priority：** P2。
- **Depends on / blocked by：** 依赖同行采集会话重构上线后，至少有主/备会话、可靠心跳与会话级任务审计数据。

## P2：评论上报进后端（扩展→API→Postgres，自动语料回归）

- **What：** 把 live-comment-capture 采集的评论按批次上报到工作台后端（新表 + 新端点 + 扩展开关），快捷回复测试台从「手动贴 md」升级为「下播自动出回归报告」。
- **Why：** 快捷回复模块（`docs/plans/2026-07-21-quick-replies-module.md`）上线后，最自然的下一步；评论实时语料是话术库持续补条目和错配率周报的数据源。
- **Pros：** 扩展 `background.js` 的 `requestJson`/base URL 上报链路现成（千川素材、截图已在用）；评论采集在扩展侧已稳定跑了多场；测试台引擎与 golden 断言直接复用。
- **Cons：** 评论首次进后端，要新表+新端点+扩展开关；且 live-comment-capture 当初「刻意不出本机」的设计决定需要正式推翻并记录理由（隐私面：昵称随评论入库）。
- **Context：** 当前评论仅存 `chrome.storage.local`（`liveCommentCapture`），手动导出 md。上报后可按场次落 `live_comments` 表，测试台改为「选场次→自动回归」。
- **Effort estimate：** M（human）→ S（CC + gstack）。
- **Priority：** P2。
- **Depends on / blocked by：** 快捷回复模块（T0-T10）上线并跑稳至少一周。

## P3：扩展 popup 实时推荐话术

- **What：** 直播中观众提问一出现，扩展 popup（或中控台页面浮层）直接亮起匹配到的推荐话术，省掉「复制→粘贴→匹配」三步。
- **Why：** 快捷回复的终极形态，把匹配器从「中控主动查」变成「系统主动推」。
- **Pros：** 匹配引擎是纯 ESM 零依赖，可直接进扩展；评论流已在扩展内（collector 批次事件），不需要后端往返。
- **Cons：** popup/content script UI 改造面大；实时推荐的误推会分散主播注意力，需要静音/聚焦模式设计；依赖评论上报（Phase 2）或引擎进 popup 的替代路径选型。
- **Context：** 愿景锚点，实施时间另议。引擎文件：`frontend/dashboard/src/quick-replies/quickReplyMatcher.js`（随快捷回复模块落地）。
- **Effort estimate：** L（human）→ M（CC + gstack）。
- **Priority：** P3。
- **Depends on / blocked by：** 快捷回复模块上线；优先依赖「评论上报进后端」TODO 完成。
