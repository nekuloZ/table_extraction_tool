# 同行定时采集

更新日期：2026-07-19

## 模块边界

本模块负责“同行目标、抖店访问账号、固定浏览器来源和采集任务”的服务端编排。

- 达人号固定从 `buyin`（抖音电商精选联盟）查询。
- 企业号固定从 `compass`（商家视角抖音罗盘）查询，且每个同行目标只选一个主品类。
- 一个抖店访问账号可以登记多个品类；企业号只能使用其中一个主品类。
- 每个访问账号应绑定独立的同行查询容器。容器中存在 `qianchuan` 实时连接时，禁止创建目标、创建手动任务或领取同行任务。
- 本模块不保存 Cookie、密码、token 或浏览器 profile 路径；登录态只保留在采集电脑的浏览器容器中。

## 任务生命周期

```text
07:00 Asia/Shanghai
  -> scheduled queued / missed
  -> collector claim
  -> claimed
  -> succeeded | failed | login_required | missed
```

- 定时任务按 `watchTargetId + scheduledFor` 幂等创建；重复启动不会产生重复任务。
- 当 07:00 时固定来源离线、未授权、无有效租约或容器被实时千川占用，直接标记 `missed`，不会自动补抓。
- 已创建但 15 分钟内未领取的定时任务同样标记 `missed`；手动任务是独立任务，保留实际创建时点。
- 同一 `accessAccountId + deviceId + containerId` 的有效任务串行领取；不同固定来源可以并行。
- `login_required` 仅暂停同一固定来源的待领取任务，不影响其他访问账号、设备或容器。
- 删除同行目标为软删除，只取消其尚未领取的任务，已有运行记录保留审计。

## 服务边界

- `src/routes/competitor-collection.js`：HTTP 请求适配。
- `src/services/competitor-collection-service.js`：品类、来源、租约与任务状态规则。
- `src/services/competitor-collection-scheduler.js`：仅在上海时间 07:00 派发。
- `src/db/repositories/competitor-collection-repository.js`：账号、目标、任务和原子领取 SQL。

## 采集终端边界（P0-B）

- `desktop/collector/collector-runtime.js` 是唯一的本机 Profile、来源凭据、服务器领取和浏览器启动 owner；它复用 `BrowserSessionAgent` 的既有容器与本机身份文件。
- Electron 只显示终端、来源、当前任务和错误状态，并通过本地 RPC 调用 runtime；它不直接写 Profile，也不直接处理网页 DOM。
- runtime 只在 `127.0.0.1:17892` 提供桥接。Native Host 将扩展请求转发到该地址；桥接响应绝不返回 `deviceCredential`。
- 扩展在 P0-C 才会登记来源、领取页面任务、回传结果。P0-B 不猜测 Buyin/罗盘选择器，也不启用旧的本地同行 alarm。
- 运行时启动时使用 `collector-runtime.lock` 拒绝第二个控制者；同一浏览器 Profile 被占用时终端显示可重试错误。

## 企业号罗盘首次页面验证

罗盘市场-达人榜单的真实 DOM 尚未验证时，插件不会把页面文字或任意表格当成同行数据写入。

1. 在已绑定的独立罗盘容器里手动登录，并打开“市场 - 达人榜单”。
2. 在工作台对一个企业号创建“手动补抓”。
3. 该任务会以 `dom_adapter_unverified` 失败，并在任务历史的说明中附上匿名 DOM 摘要（页面路径、输入控件、按钮、表头）。
4. 摘要不含榜单行、Cookie、密码或 token；基于该真实结构补齐 selector 后，再重新运行同一目标。

## 新功能添加指南

1. 新增抓取字段时，优先放入 `resultSnapshot`，并先补数据契约和采集端版本协商。
2. 新来源类型需要同时更新目标输入校验、数据库约束、容器 URL 校验与采集端 DOM 契约。
3. 不要将实时直播数据容器复用于同行查询；两者的调度和失败状态必须保持隔离。
