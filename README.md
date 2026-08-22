# 直播运营工作台

系统以直播排班为前置输入，为每个排班场次生成每日数据单。运营上传对应场次的中控截图后，服务使用腾讯云 `GeneralAccurateOCR` 识别指标，并按接播规则计算真实数据。

## 当前规则

- 不做账号系统。
- 一条排班只能选择一位主播，并必须填写直播账号。
- 一个排班场次对应一个数据单；跨日班次仍是一场，归属开始日期。
- 同直播间、同账号、相邻时段且主播变化时自动判断为接播。
- 接播场次的累计指标先扣减前序数据单最终值，再计算衍生指标。
- OCR 中的观看成交率、商品点击成交率和千次观看成交金额不作为最终值。
- 观看成交率、曝光进入率、千次观看成交金额、客单价、退货率和 ROI 使用真实基础数据重新计算。
- 每小时数据是当前数据单、当前主播整场数据除以实际直播时长所得的小时均值。
- 净成交金额由 `直播间成交金额 - 退款金额` 自动计算；退款金额可人工修正，修正后净成交、退款率、净成交 ROI 与每小时净成交自动重算。
- 每个有排班的场次都要完成数据单；未实际开播可标记“未开播”。
- OCR 结果保存为原始值、标准化值、计算值和最终值，最终值可人工修正。
- 重新上传会替换当前截图，但历史快照仍保留用于审计。
- 日期边界固定为 `Asia/Shanghai`。
- 上传来源只记录客户端 IP。
- 原图使用 `AES-256-GCM` 加密后保存到 Cloudflare R2，由应用解密查看。
- OCR 与结构化结果保存到 PostgreSQL。

长期开发文档见 [docs/README.md](docs/README.md)。涉及数据公式、汇总、图表或字段展示时，以 [数据口径契约](docs/data-contract.md) 为准；涉及接口时，以 [API 契约](docs/api-contract.md) 为准。

## 本地运行

```powershell
Copy-Item .env.example .env
# 填写 .env 中的 PostgreSQL、腾讯云 OCR、Cloudflare R2 配置
npm install
npm test
npm start
```

访问 `http://127.0.0.1:27890`。

## Docker 部署

```powershell
Copy-Item .env.example .env
# 填写生产配置
docker compose up -d --build
docker compose ps
```

默认开放端口 `27890`，健康检查地址为 `/health`。

生产环境必须使用发布目录、共享 `.env`、部署前数据库备份及固定 Compose 项目名。完整步骤见 [部署与回滚文档](docs/deployment.md)。

## API

完整接口契约见 [docs/api-contract.md](docs/api-contract.md)。README 只保留常用入口。

- `POST /api/snapshots`：上传 `multipart/form-data` 图片字段 `image`
- `GET /api/snapshots?date=YYYY-MM-DD`：查询上海时区某天的全局记录
- `GET /api/snapshots/:id`：获取快照详情及 OCR 原始数据
- `GET /api/snapshots/:id/image-url`：获取应用内原图地址
- `GET /api/snapshots/:id/image`：解密并返回原图

### 直播数据单

- `GET /api/live-data-sheets?date=YYYY-MM-DD`：按排班顺序生成并列出当天数据单
- `GET /api/live-data-sheets/:id`：获取单条数据单
- `POST /api/live-data-sheets/:id/upload`：上传当前场次截图并执行 OCR
- `POST /api/live-data-sheets/:id/confirm`：保存人工修正并完成数据单
- `POST /api/live-data-sheets/:id/not-started`：标记未开播
- `PATCH /api/live-data-sheets/:id/context`：调整少量实际信息
- `PATCH /api/live-data-sheets/:id/continuation`：人工覆盖接播判断

服务启动后每小时预生成当天和次日数据单；列表接口同时提供幂等补生成。

### 千川素材数据

素材数据绑定到某个千川数据单，用于保存「直播间画面」和「视频」tab 的素材明细。

- `GET /api/qianchuan-materials?qianchuanDataSheetId=ID`：查询某个千川数据单下的素材批次和明细
- `GET /api/qianchuan-materials/tasks?date=YYYY-MM-DD`：按排班/数据单列出当天自动派生的素材抓取任务
- `PUT /api/qianchuan-materials/links`：配置某个直播间 + 账号对应的千川推广详情页链接
- `POST /api/qianchuan-materials/tasks`：为单场抓取生成短期执行 token，交给浏览器插件使用
- `POST /api/qianchuan-materials/import`：手动导入标准 JSON 或 CSV 文本
- `POST /api/qianchuan-materials/tasks/:token/upload`：浏览器插件用 token 上传抓取结果

浏览器插件 MVP 位于 `extensions/qianchuan-material-capture/`。插件由工作台一键唤起，只抓当前单场的「直播间画面」和「视频」第一页，上传结构化数据，不上传 Cookie 或千川账号密码。

### 排班表

直播模块使用统一左侧导航：

- `/schedule`：直播排班
- `/streamers`：主播管理
- `/live-data`：直播数据

排班页面按单个直播间查看一周：

- 顶部用标签页切换五个可改名直播间，横向固定周一至周日七列
- 纵向展示完整 24 小时，桌面端根据视口剩余高度压缩到一屏
- 每 30 分钟显示时间刻度，拖动班次调整时间或星期，拉上下边缘调整时长
- 拖动空白处可框选新增时段，点击班次使用轻量侧边编辑
- 支持跨日班次，例如 `22:00-02:00`；次日显示“接上日”延续段
- 支持复制上一周到当前周后继续微调
- 主播使用统一字典，在独立主播管理页新增、改名、停用和删除
- 手工排班与导入预览中的直播间、主播均使用统一选项
- 支持粘贴 Excel 表格、上传 `.xlsx` 或 `.csv`，导入前提供可编辑预览
- 导入会替换同一日期、同一直播间的已有排班

排班 API：

- `GET /api/schedules?date=YYYY-MM-DD`
- `GET /api/schedules/week?start=YYYY-MM-DD&room=直播间名称`
- `GET /api/schedules/rooms`
- `PUT /api/schedules/rooms/:slot`
- `GET /api/schedules/streamers`
- `POST /api/schedules/streamers`
- `PUT /api/schedules/streamers/:id`
- `POST /api/schedules/streamers/:id/archive`
- `POST /api/schedules/streamers/:id/restore`
- `GET /api/schedules/readiness?roomId&date`
- `DELETE /api/schedules/streamers/:id`
- `POST /api/schedules/copy-day`
- `POST /api/schedules/copy-week`
- `POST /api/schedule-shares`：以直播间已配置的飞书群创建指定日期的外发记录；客户端提交版本号与 `requestId`，不再传递 `chatId`
- `GET /api/schedule-shares?roomId&from&to&cursor`、`GET /api/schedule-shares/:recordId`、`POST /api/schedule-shares/:recordId/retry`、`POST /api/schedule-shares/:recordId/revoke`
- `POST /api/schedules/preview-text`
- `POST /api/schedules/preview-file`
- `POST /api/schedules/import`
- `POST /api/schedules`
- `PUT /api/schedules/:id`
- `DELETE /api/schedules/:id`

## 浏览器会话代理

罗盘/千川大屏的数据连接由插件 + 本机浏览器会话代理共同管理，完整安装与使用说明见 [插件 README](extensions/qianchuan-material-capture/README.md#浏览器会话代理p2p23windows)。

面向同事分发时，不需要同事预装 Node：

```powershell
npm run package:browser-session-agent
```

生成的 `dist/browser-session-agent/` 可直接交给同事，双击 `install-browser-session-agent.cmd` 完成安装并立即启动。代理只在 `127.0.0.1:17891` 监听，登录态保留在本机 Chrome 容器中，工作台不保存 Cookie、密码或 profile 路径。
