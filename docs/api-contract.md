# API 契约

更新日期：2026-07-06

本文档汇总当前后端 API。新增或修改接口时，必须同步更新本文件和对应模块文档。

## 1. 通用约定

基础地址：

```text
本地开发：http://127.0.0.1:27890
生产服务：http://159.75.92.235:27890
```

响应：

- 成功：`{ "data": ... }`
- 失败：`{ "error": "可读错误" }`

日期：

- 使用 `YYYY-MM-DD`。
- 业务日期固定按 `Asia/Shanghai`。
- 跨日班次归属开始日期。

上传：

- 图片只支持 PNG/JPEG。
- 上传接口有文件大小和频率限制。
- 原图通过应用接口解密查看，不走静态文件。

## 2. 健康检查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 服务和依赖健康状态 |

## 3. 全局截图

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/snapshots?date=YYYY-MM-DD` | 查询某天截图 |
| POST | `/api/snapshots` | 上传全局截图，字段名 `image` |
| GET | `/api/snapshots/:id` | 获取截图详情和 OCR 数据 |
| GET | `/api/snapshots/:id/image-url` | 获取应用内原图地址 |
| GET | `/api/snapshots/:id/image` | 解密返回原图 |

## 4. 直播数据单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/live-data-sheets?date=YYYY-MM-DD` | 生成并列出当天直播数据单 |
| GET | `/api/live-data-sheets/:id` | 获取单张直播数据单 |
| GET | `/api/live-data-sheets/:id/snapshots` | 获取截图池 |
| PATCH | `/api/live-data-sheets/:id/current-snapshot` | 切换当前采用截图 |
| POST | `/api/live-data-sheets/:id/snapshots/:snapshotId/ocr` | 重新 OCR 指定截图 |
| POST | `/api/live-data-sheets/auto-upload` | 自动上传并挂载直播数据单 |
| POST | `/api/live-data-sheets/:id/upload` | 上传当前场次截图 |
| POST | `/api/live-data-sheets/:id/import` | 手工导入直播指标 |
| POST | `/api/live-data-sheets/:id/confirm` | 保存修正并确认 |
| POST | `/api/live-data-sheets/:id/not-started` | 标记未开播 |
| POST | `/api/live-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/live-data-sheets/:id/context` | 调整实际信息 |
| PATCH | `/api/live-data-sheets/:id/continuation` | 覆盖接播判断 |

## 5. 千川数据单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-data-sheets?date=YYYY-MM-DD` | 生成并列出当天千川数据单 |
| GET | `/api/qianchuan-data-sheets/:id` | 获取单张千川数据单 |
| GET | `/api/qianchuan-data-sheets/:id/snapshots` | 获取截图池 |
| PATCH | `/api/qianchuan-data-sheets/:id/current-snapshot` | 切换当前采用截图 |
| POST | `/api/qianchuan-data-sheets/:id/snapshots/:snapshotId/ocr` | 重新 OCR 指定截图 |
| POST | `/api/qianchuan-data-sheets/auto-upload` | 自动上传并挂载千川数据单 |
| POST | `/api/qianchuan-data-sheets/:id/upload` | 上传当前场次截图 |
| POST | `/api/qianchuan-data-sheets/:id/import` | 手工导入千川指标 |
| POST | `/api/qianchuan-data-sheets/:id/confirm` | 保存修正并确认 |
| POST | `/api/qianchuan-data-sheets/:id/reset` | 重置清零 |
| PATCH | `/api/qianchuan-data-sheets/:id/context` | 调整实际信息 |
| PATCH | `/api/qianchuan-data-sheets/:id/continuation` | 覆盖接播判断 |

## 6. 千川素材

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-materials/assets` | 查询素材资产分析 |
| GET | `/api/qianchuan-materials?qianchuanDataSheetId=ID` | 查询单张千川数据单下素材 |
| GET | `/api/qianchuan-materials/tasks?date=YYYY-MM-DD` | 列出当天采集任务 |
| PUT | `/api/qianchuan-materials/links` | 保存直播间 + 账号链接 |
| POST | `/api/qianchuan-materials/tasks` | 创建短期采集 token |
| POST | `/api/qianchuan-materials/import` | 手工导入素材数据 |
| POST | `/api/qianchuan-materials/tasks/:token/upload` | 执行器上传采集结果 |

常用查询参数：

- `date`
- `startDate`
- `endDate`
- `roomName`
- `accountName`
- `tabType`
- `granularity`

## 7. 排班与主播

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/schedules?date=YYYY-MM-DD` | 获取当天排班 |
| GET | `/api/schedules/week?start=YYYY-MM-DD&room=直播间` | 获取周排班 |
| GET | `/api/schedules/rooms` | 获取直播间 |
| PUT | `/api/schedules/rooms/:slot` | 改名直播间 |
| GET | `/api/schedules/streamers` | 获取主播列表 |
| POST | `/api/schedules/streamers` | 新增主播 |
| PUT | `/api/schedules/streamers/:id` | 更新主播 |
| DELETE | `/api/schedules/streamers/:id` | 删除主播 |
| GET | `/api/schedules/operators` | 获取中控列表 |
| GET | `/api/schedules/export` | 导出排班 Excel |
| POST | `/api/schedules/preview-text` | 预览文本排班 |
| POST | `/api/schedules/preview-file` | 预览文件排班 |
| POST | `/api/schedules/import` | 导入排班 |
| POST | `/api/schedules/copy-day` | 复制一天 |
| POST | `/api/schedules/copy-week` | 复制上一周 |
| POST | `/api/schedules/share-day` | 发送当天排班到飞书 |
| POST | `/api/schedules` | 新增排班 |
| PUT | `/api/schedules/:id` | 更新排班 |
| DELETE | `/api/schedules/:id` | 删除排班 |

## 8. 数据对比

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/live-comparison/share` | 生成或分享日报图 |
| POST | `/api/live-comparison/interpret` | 按模板解释数据 |
| GET | `/api/live-comparison/hosts/:hostName/sessions` | 查询主播历史场次 |

`interpret` 常用模板：

- `daily`
- `qianchuanOperator`
- `hostRace`
- `accountRace`
- `weekOverWeek`

## 9. 接口新增规则

新增接口前先判断：

1. 能否复用现有模块 API。
2. 是否需要幂等。
3. 是否会改变数据口径。
4. 是否需要失败隔离。
5. 是否需要前端契约测试。

route 文件只做 HTTP 适配，不写关键业务规则。
