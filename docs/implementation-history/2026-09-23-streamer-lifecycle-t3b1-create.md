# 主播全生命周期：T3b1 原子创建与启动兼容

日期：2026-09-23。状态 `T3B1_CREATE_LOCAL_VERIFIED`；T3 及整体仍 `in_progress`。本批未切换 HTTP/页面，不可单独发布。

## 发现与批次边界

用户继续下一步后，按 executing-plans 核对 T3a 与冻结契约。现有 `schedule_streamers_room_ids_check` 要求至少一个直播间，旧启动迁移还会给 `room_names=[]` 的主播补历史/全部房间，再据此填 room_ids。这与“不再关联直播间、按品创建”冲突，单改 INSERT 会失败；单放宽 CHECK 则在重启后被重新绑定房间。

因此本批先闭合“原子创建＋幂等回执＋启动兼容”，不同时开放尚未实现的归档/恢复/更正。范围冻结后改 6 个源码/测试文件，根目录另记本文和 TODOS。独立树仍为 `.runtime/streamer-lifecycle-20260922` / `codex/streamer-lifecycle-20260922`，基线 `131d1585da3e1971104e302efdd72f7a41bd4e8f`；保留前批累计未提交内容。

## 实际变更

1. `src/domain/streamer-lifecycle.js`：新增创建输入规范化，明确阶段、真实日期、至少一个品和 UUID；姓名/备注沿用原长度限制，品 ID 排序并去重校验，拒绝旧 roomIds、伪造 actor/归档开关等额外字段，不默认全职。
2. `src/db/repositories/schedule-streamer-repository.js`：新增暂不接路由的 `createStreamerWithLifecycle`，复用原资格独占锁、事务、姓名与别名保护。先查同请求回执；同内容返回原结果、不同内容明确 `STREAMER_REQUEST_CONFLICT`。档案、别名、品关系、合作段、阶段、操作前后值及回执一次提交。数据库日期以 YYYY-MM-DD 保存到回执，避免首次响应与重试因 Date JSON 时区转换不一致。回执明确 resultRevision/replayed，不伪装为最新档案。
3. `src/db/migrations.js`：旧 room_names 自动回填和无房间预检仅排除已有明确 `create` 操作记录的新模式主播；旧档案继续原检查，不因空品/空房间直接放行。旧约束创建识别新约束名，避免重启时先重新加回旧非空限制。
4. `src/db/streamer-lifecycle-migrations.js`：替换为允许空旧房间数组的命名约束，仍禁止未知房间、重复和 NULL 元素；不改变旧房间数据或自动执行品映射。
5. `test/streamer-lifecycle-create.test.js`：25 项真实创建输入规则测试，包含顺序无关规范化、三种明确阶段、非法/缺失字段、非法品及额外生命周期字段。
6. `scripts/verify-streamer-lifecycle-create-postgres.js`：沿已有一次性本机 PG harness，11 组真实仓储/SQL 场景；不 mock 创建内部步骤。并发测试持有真实资格锁并观察两条实际连接等待后再释放；注入数据库触发器在最后的操作回执 INSERT 处失败，验证全事务回滚。

未新增通用历史平台或第二套创建表单。旧 API 和普通保存尚未切换，因此不能把本批新命令当作已对外启用；本批没有 legacy_import 回填、转阶段、结束、再合作、更正、撤销、工作量查询或生产映射。操作者身份仍待服务层接入既有认证上下文，当前未对外命令不接受客户端 actor；完整请求重试 HTTP 和响应中断仍待后续验证。

## 验证结果与证据

相对路径以实施工作树为准。

- 创建/期间规则与迁移结构：`node --test test/streamer-lifecycle-create.test.js test/streamer-lifecycle-domain.test.js test/db-shape.test.js test/migration-groups.test.js`，**66/66** 通过。
- 主播、排班、结构相邻回归：**536/536** 通过，0 失败/跳过，日志 `.runtime/t3b1-focused.log`。
- 专用 PG：`node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-create-postgres.js`，**11/11** 通过，退出码 0。日志 `.runtime/t3b1-create-postgres.log`；报告 `.runtime/streamer-lifecycle-create-ebbac506-46ac-4d06-aa7b-ec8bf3b7ee0d.json`。
- 既有 T1–T3a PG：`node scripts/run-postgres-gate.js scripts/verify-streamer-lifecycle-postgres.js`，**39/39** 通过，退出码 0。日志 `.runtime/t3b1-existing-postgres.log`；报告 `.runtime/streamer-product-mapping-bed0aa8f-d77a-4937-9463-0c20ad6c5694.json`。
- 全量 Chrome 串行回归 `npm run test:serial`：**2613 通过 / 0 失败 / 2 条件跳过**，共 2615 tests，退出码 0，约 218.7 秒。日志 `.runtime/t3b1-full-tests-chrome.log`；两个跳过分别为账号对标、截图备份的专用 PG URL 条件测试，本批不声称执行了这两个独立 gate。上述主播相关两套专用 PG 已分别在真实隔离库完成。
- `git diff --check` 通过；6 个本批文件严格 UTF-8 解码且无 BOM，核心文件 Node 语法检查通过。没有前端变动，本批不重做视觉检查/前端构建，也不引用上批视觉结果充数。

专用 PG 11 组分别验证：完整原子创建；规范化相同请求与不同内容冲突；非试播不伪造试播日期；双连接同请求只创建一个档案；不同请求同名只允许一个；归档别名保护/品不存在无写入；最后一步真实 SQL 错误全回滚并用原请求号成功重试；重放旧回执不覆盖后来姓名/备注/品/revision；其他动作不能占同 UUID 被当作创建重放；完整 migrate 两次保持新档案空房间及期间/品/回执；未解析旧房间仍阻止启动且事务回滚，非法数组仍被 CHECK 拒绝。

“回执丢失”本批验证的是已提交命令的旧回执重放与不二次写入；未注入真实 HTTP 断连，不声称 HTTP 响应丢失验收。用于归档别名/后来更名的 SQL 夹具只证明身份和旧回执保护，不能代替后续真实归档命令验收。旧姓名别名启动回填可能给合成更名追加新别名，原别名不丢；档案、期间、品与回执严格比较无变化。

## 实现指纹（SHA-256）

| 文件 | SHA-256 |
| --- | --- |
| src/db/migrations.js | `d5307a42df072d6b8251905a6f8cd023d1405eb576d1e827ab06e81b9e5bd9f6` |
| src/db/streamer-lifecycle-migrations.js | `afb5ea38af138c07134d3bf2e2a9f112912904ab4be99e34a74f6acc1e339ab9` |
| src/db/repositories/schedule-streamer-repository.js | `0c4482ec74f2fa41b74cbee6e2dbe72467cc72566503535d837915bb8ed9c46b` |
| src/domain/streamer-lifecycle.js | `cba1be7d0d5781e823b453bd7ddec4a952b470d4c8acbe505b90b9c5770d8966` |
| test/streamer-lifecycle-create.test.js | `73f8543bb332c5a4ca4fdaa9ce87d3f9fa7988581b97bce12c304e610f8451c4` |
| scripts/verify-streamer-lifecycle-create-postgres.js | `ccea88aea7a7ddfc09fcb480d40ea778211e636f94714fc34496c5aeb5658843` |

## 原则与下一步

KISS/DRY：沿原仓储、资格锁、事务和名字校验，不另造框架。SRP/SOLID：输入规范化归纯规则，SQL 与原子保存归仓储，未来 HTTP 只负责认证与调用。YAGNI：不扩工资、品管理、自动归档或采集准入。

本批主要挑战是“保存成功但下次启动被旧迁移改回”的跨版本边界，已通过完整迁移重跑两次验证，而非只测新增表 SQL。下一批 T3b2 继续单次遗留留痕及阶段/结束/再次合作/更正/撤销原子命令，再统一转接创建与旧兼容 API，传递现有认证操作者并补真实 HTTP 失败边界；之后 T4 页面及草稿版本。实际工作量仍只按数据单，不改为排班时长。

未提交、未生产迁移/映射、未部署；工作树保留累计实现，不宣称干净。根目录 docs 仍被 ignore，统一交付时须显式纳入。
