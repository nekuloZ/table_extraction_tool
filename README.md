# 经营快照台

上传直播经营截图后，服务使用腾讯云 `GeneralAccurateOCR` 识别整张图片，并按坐标拆分核心指标、实时流量、渠道、商品和趋势模块。

## 当前规则

- 不做账号系统。
- 所有上传按服务器接收时间进入同一条全局时间线。
- 当天每条记录与时间上紧邻的上一条比较增长率。
- 日期边界固定为 `Asia/Shanghai`。
- 上传来源只记录客户端 IP。
- 原图使用 `AES-256-GCM` 加密后保存到 Cloudflare R2，由应用解密查看。
- OCR 与结构化结果保存到 PostgreSQL。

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

## API

- `POST /api/snapshots`：上传 `multipart/form-data` 图片字段 `image`
- `GET /api/snapshots?date=YYYY-MM-DD`：查询上海时区某天的全局记录
- `GET /api/snapshots/:id`：获取快照详情及 OCR 原始数据
- `GET /api/snapshots/:id/image-url`：获取应用内原图地址
- `GET /api/snapshots/:id/image`：解密并返回原图

### 排班表

访问 `/schedule` 管理直播排班：

- 左侧纵向展示 24 小时时间轴，横向固定五个直播间列
- 直播间列名可行内修改，并同步该直播间已有排班
- 每 15 分钟一条辅助线、每 30 分钟显示时间，支持 5 分钟精度调整
- 可纵向拖动班次、拉伸起止时间
- 点击空白处新增，点击班次使用轻量侧边编辑
- 支持把前一天整日排班复制到当前日期后继续微调
- 主播使用统一字典，可在排班页内新增、改名、停用和删除
- 手工排班与导入预览中的直播间、主播均使用统一下拉选项
- 支持粘贴 Excel 表格、上传 `.xlsx` 或 `.csv`，导入前提供可编辑预览
- 导入会替换同一日期、同一直播间的已有排班

排班 API：

- `GET /api/schedules?date=YYYY-MM-DD`
- `GET /api/schedules/rooms`
- `PUT /api/schedules/rooms/:slot`
- `GET /api/schedules/streamers`
- `POST /api/schedules/streamers`
- `PUT /api/schedules/streamers/:id`
- `DELETE /api/schedules/streamers/:id`
- `POST /api/schedules/copy-day`
- `POST /api/schedules/preview-text`
- `POST /api/schedules/preview-file`
- `POST /api/schedules/import`
- `POST /api/schedules`
- `PUT /api/schedules/:id`
- `DELETE /api/schedules/:id`
