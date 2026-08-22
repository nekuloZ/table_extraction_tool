# 直播评论采集模块

更新日期：2026-08-11

## 1. 模块职责

直播评论采集是浏览器插件（`extensions/qianchuan-material-capture`）内的本机模块：在百应直播中控台页面（`https://buyin.jinritemai.com/dashboard/live/control*`）观察页面自身的评论响应，收集开启采集后可见的评论，并导出 Markdown / TXT。它不向工作台后端写入评论。

只负责：

- 在已登录的中控台页面上下文内，从页面自身的评论轮询响应中收集评论。
- 保存评论基础字段：评论 ID、昵称、内容、到达时间。
- 按评论 ID 去重，整场直播累积在本机 `storage.local`。
- 导出 Markdown / TXT 到本地下载目录。

不负责：

- 不接工作台后端、不上传服务器、不做工作台页面。
- 不自动导入工作台的“评论分析与快捷回复”；该页面只接受用户显式粘贴或选择的 Markdown / TXT 语料。
- 不抓徽章分类（潜在新客/问询）、置顶或主播消息（接口里没有，只有 DOM 有）。
- 不影响千川素材采集、同行采集、数据连接、排班等现有逻辑。

## 2. 数据流

```text
百应直播中控台页面（页面自身请求 GET /api/anchor/comment/info?cursor=...）
  └─ live-comment-network-bridge.js（MAIN world，document_start）
       persistWrappedMethod 包装 fetch/XHR，解析响应 data.comment_infos，
       归一化为 {commentId, uid, nickName, content, type}，
       连同 isLiving、receivedAt 写入 attribute "data-live-comment-capture"
       并派发 CustomEvent "live-comment-capture-batch"
  └─ live-comment-collector.js（隔离世界）
       监听事件、读 attribute，chrome.runtime.sendMessage({type: "LIVE_COMMENT_BATCH"})
  └─ background.js
       仅 capturing=true 时 LiveCommentStore.appendBatch 去重后写 storage.local
       （storage key：liveCommentCapture）
  └─ popup.html / popup.js「直播评论采集」卡片
       页面检测横幅（非中控台页显示「一键打开」）、空状态三步引导、
       大字条数 + 活性信号（呼吸点 + 最新一条相对时间）、主按钮开始/停止切换、
       导出 Markdown / 导出 TXT（0 条禁用）、清空（0 条隐藏），打开期间每 3 秒自动刷新；
       导出复用 downloadDataUrl，文件名 live-comments-YYYYMMDD-HHmm.md/.txt
```

纯逻辑（归一化、去重、渲染）集中在 `live-comment-store.js`（UMD），background 通过 `importScripts` 使用，node 测试直接 require。

bridge 只包装页面已有的 `fetch` / XHR 并读取响应副本，不创建评论请求，也不决定页面的 cursor 或轮询频率。

## 3. 消息与存储

| 消息类型 | 作用 |
| --- | --- |
| `LIVE_COMMENT_BATCH` | collector 转发的一批评论；未在采集状态时直接丢弃 |
| `LIVE_COMMENT_START` | 开始采集；不清空已有评论，可继续同一场 |
| `LIVE_COMMENT_STOP` | 停止采集，评论保留 |
| `LIVE_COMMENT_STATUS` | 返回 `{capturing, count, startedAt, lastReceivedAt}` |
| `LIVE_COMMENT_EXPORT` | 参数 `format: "md" \| "txt"`，渲染后经 `chrome.downloads` 下载 |
| `LIVE_COMMENT_CLEAR` | 清空本机已采集的评论，回到初始态 |

会话形状：`{ capturing, startedAt, source: "buyin_live_control", comments: [], seenIds: [], lastReceivedAt: null }`。`lastReceivedAt` 在批次实际新增评论时更新为该批次到达时间，供 popup 展示「最新一条 X 前」的活性信号。

## 4. 与评论分析的集成边界

| 边界 | 已确认行为 |
| --- | --- |
| 插件采集结果 | 只保存在浏览器 `storage.local`，并按用户操作导出 `.md` / `.txt` 文件。 |
| 评论分析输入 | 工作台页面读取用户选择的 `.md` / `.txt` 文件或粘贴文本；不读取插件本机存储。 |
| 自动接力 | 未实现。插件导出后是否被人工导入，由用户工作流决定。 |
| 服务端评论原始库 | 未确认；本模块的已读 route、service 与测试未提供评论上传 API。 |

## 5. 已知限制与待复验项

- 评论接口是增量 cursor 轮询：中途开始采集、或页面刷新期间的评论补不回来。
- 页面必须保持打开：页面自身的评论请求是唯一采集来源，插件不发额外请求。
- 主播自己账号的回复在接口里也是普通评论（`type: 1`），不做区分。
- 评论本身没有时间戳，导出的「到达时间」是批次到达本机的时间。
- 评论保存在本机 `storage.local`，换浏览器/设备不共享；清空后不可恢复。
- 百应接口的长期可用性、cursor 重放语义、固定轮询间隔与字段完整性均为 `unknown`，需在 W7 使用真实页面复验。

## 6. 测试

```bash
node --test test/live-comment-store.test.js test/live-comment-capture-contract.test.js
```

- `live-comment-store.test.js`：归一化过滤、去重保序、Markdown/TXT 渲染。
- `live-comment-capture-contract.test.js`：manifest 接线、bridge 拦截目标接口、background 消息分发、popup 卡片。
