# 千川计划登记

更新日期：2026-08-11

## 1. 模块职责

本模块维护工作台中的巨量千川计划登记，建立计划详情页、直播间、直播账号和可选千川账号的可追溯归属。

只负责：

- 新增、查看、修正和删除工作台内的计划登记。
- 校验官方计划详情页 URL，提取并持久化 `aavid` 与 `adId`。
- 将 URL 归一为不含登录态和跟踪参数的 `canonicalUrl`。
- 发布 `qianchuan-plans` 协作变更 topic，供打开页面静默刷新。

不负责：

- 创建、暂停、删除或修改巨量千川后台中的真实计划。
- 采集计划消耗、素材、成交或向数据单写入指标。
- 保存 `msToken`、`a_bogus` 等登录态和追踪参数。

## 2. 用户与入口

| 项 | 内容 |
| --- | --- |
| 主要用户 | 运营 |
| 页面入口 | `/qianchuan-plans` |
| API 前缀 | `/api/qianchuan-plans` |
| Primary action | 粘贴计划详情页链接并绑定到直播间与账号 |

## 3. 核心规则

- 只接受 `https://qianchuan.jinritemai.com/uni-prom/detail`，并要求 `aavid` 与 `adId`。
- `planName`、`roomName`、`accountName` 必填，`qianchuanAccountName` 可为空。
- 服务端重建只含 `aavid`、`adId` 的 `canonicalUrl`；返回值也不应包含原始登录或跟踪参数。
- `adId` 在计划登记中唯一；重复创建返回 `409`，不存在的更新或删除返回 `404`。
- 删除操作只移除工作台登记，前端会明确提示不会删除千川后台计划。

## 4. 模块边界

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面 | `frontend/dashboard/src/views/QianchuanPlansView.jsx` | 列表、表单、删除确认与实时刷新 |
| route | `src/routes/qianchuan-plans.js` | CRUD HTTP 边界和协作通知 |
| service | `src/services/qianchuan-plan-service.js` | 输入规范化、重复冲突和不存在处理 |
| domain | `src/domain/qianchuan-plan.js` | 官方 URL、字段和 ID 纯校验；序列化输出 |
| repository | `src/db/repositories/qianchuan-plan-repository.js` | `qianchuan_plans` CRUD SQL |
| 协作 | `src/collaboration/route-mutation.js` | 广播 `qianchuan-plans` topic |

## 5. API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/qianchuan-plans` | 按最近更新时间列出计划登记 |
| POST | `/api/qianchuan-plans` | 创建计划登记，成功返回 `201` |
| PATCH | `/api/qianchuan-plans/:id` | 更新计划登记 |
| DELETE | `/api/qianchuan-plans/:id` | 删除工作台中的计划登记 |

完整字段约定见[API 契约](../api-contract.md#7-千川计划)。

## 6. 测试

```powershell
node --test test\qianchuan-plans.test.js
```

## 7. 新功能添加指南

1. 若要新增计划元数据，先确认是否属于工作台登记而非千川数据单或素材数据。
2. 所有可从 URL 推导的稳定身份都在 domain 归一化；前端不能自行解析后直接信任。
3. 修改持久化字段时同步 migration、repository、service、页面、API、协作 topic 和测试。

## 8. 已知风险

- 工作台只保存链接身份和归属。计划在千川后台是否仍存在、是否可访问：`unknown`，本轮未连接真实千川账号验证。
- `adId` 的全局唯一假设由当前 schema 和服务实现确认；跨广告账户是否存在同值的外部业务语义：`unknown`。
