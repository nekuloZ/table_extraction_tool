---
title: 直播运营工作台部署与回滚
date: 2026-07-03
tags:
  - deployment
  - operations
---

# 直播运营工作台部署与回滚

本文档适用于 VPS `159.75.92.235` 上的直播运营工作台。

## 一、禁止事项

> [!danger] 不得执行
> - 不得执行 `rm -rf /opt/table-extraction`。
> - 不得删除 `/opt/table-extraction-shared`。
> - 不得执行 `docker compose down -v`。
> - 不得删除 `table-extraction_table_extraction_postgres` 数据卷。
> - 不得把 `.env`、API Token 或 Secret 提交到 Git、打包上传或粘贴到公开聊天。

代码可以重新部署，以下内容不能随代码一起删除：

- `/opt/table-extraction-shared/.env`：生产环境配置灾备。
- `/opt/table-extraction-backups/`：数据库备份。
- Docker volume `table-extraction_table_extraction_postgres`：PostgreSQL 数据。
- `R2_ENCRYPTION_KEY`：历史截图解密密钥，必须长期保留原值。

## 二、服务器目录

```text
/opt/
├─ table-extraction/                 # 当前旧版运行目录，保留
├─ table-extraction-current -> ...   # 当前 release 软链接
├─ table-extraction-releases/        # 每次部署一个新目录
│  ├─ manifest.json                  # 版本清单：current + history
│  └─ <git-commit>/
├─ table-extraction-shared/
│  └─ .env                           # root:root，权限 600
└─ table-extraction-backups/
   └─ database-YYYYMMDD-HHMMSS.sql.gz
```

项目根目录包含 `VERSION` 文件，记录当前版本号，每次部署会自动递增。

以后发布新版本时，只创建新的 release，不覆盖或删除旧 release。

## 三、使用脚本部署（推荐）

项目提供两个脚本，自动处理版本号、构建、发布和回滚。

### 3.1 部署

> [!important]
> Windows / Codex 环境必须使用 **Git for Windows Bash** 执行部署脚本，不要直接运行 `bash scripts/deploy.sh`。
>
> 直接运行 `bash` 可能命中 WSL Bash。WSL 无法正确解析 Windows Git worktree 的 `.git` 路径，常见错误是：
>
> ```text
> fatal: not a git repository: /mnt/e/.../E:/.../.git/worktrees/...
> ```

```powershell
# Windows / Codex 推荐命令：自动递增 patch 版本（1.0.0 -> 1.0.1）
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh

# 指定递增级别
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh minor   # 1.0.0 -> 1.1.0
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh major   # 1.0.0 -> 2.0.0

# 使用固定版本号
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh 1.2.3
```

脚本会：

1. 读取并递增 `VERSION`（或写入指定版本）。
2. 自动提交 `VERSION` 变更。
3. 运行 `npm test`。
4. 打包、上传、备份数据库、构建镜像、启动容器。
5. 切换 `/opt/table-extraction-current` 软链接。
6. 在 `/opt/table-extraction-releases/manifest.json` 记录当前版本和历史版本。

环境变量：

- `DEPLOY_KEY`：SSH 私钥路径，默认 `$HOME/.ssh/openclaw.pem`
- `VPS_USER`：默认 `ubuntu`
- `VPS_HOST`：默认 `159.75.92.235`
- `VPS_PORT`：应用端口，默认 `27890`
- `COMPOSE_PROJECT`：Docker Compose 项目名，默认 `e9f712e`

### 3.1.1 同行采集会话 v2 发布检查

本次功能涉及数据库迁移、采集终端和浏览器扩展，必须按以下顺序灰度验证，不能只更新 Web：

1. 先部署服务端并确认 migrations 已完成；已有 `competitor_collection_*` 历史记录会以兼容字段继续可读。
2. 在一台采集电脑升级 Electron 终端、Native Host 和浏览器扩展，确认三者均显示同行会话协议 `v2`。
3. 新建一个独立浏览器容器，在其中手动登录抖店账号；不得选择现有千川、罗盘、直播大屏或 Buyin 连接容器。
4. 在采集终端新建独立会话并手动登录抖店，打开精选联盟或电商罗盘；插件会将当前页面的登录结论回传给终端。终端投影显示为“已就绪”后，再到 Web 创建同行目标并选择该会话。
5. 对达人号和企业号各发起一次手动采集，确认服务端分别自动路由 Buyin 和罗盘；登录失效应仅显示该会话需要重新登录。
6. 次日 12:00 后复核当天健康摘要与任务时间线：定时任务应进入各自会话队列并显示 `executionSlaAt`；12:15 后补建任务仍可被领取，只有超过自身会话时限仍未完成的每日任务才显示 `missed`。另确认“采集完成”和“已入库”两个状态独立可见，投影失败时“重试入库”不重新发起页面采集。

运行审计保留 24 个月，而最小页面证据只保留 90 天。可在低峰期调用 `POST /api/competitors/collection/maintenance/evidence-retention` 执行证据清理；该操作不能删除运行审计或业务采集结果。

### 3.2 部署失败后的重试

如果脚本在版本提交前失败，可能已经把 `VERSION` 写成新版本但还没提交。此时不要再次直接运行 patch 部署，否则会继续递增版本号。

按下面流程恢复：

```powershell
# 1. 确认当前 VERSION
Get-Content VERSION

# 2. 确认 VERSION 是否只是未提交变更
git diff -- VERSION
git status --short

# 3. 用当前 VERSION 固定重跑，避免再次递增
$version = (Get-Content VERSION).Trim()
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh $version
```

如果失败发生在 `npm test`、上传、远程构建或健康检查阶段，仍然优先使用当前 `VERSION` 固定重跑。只有确认本次版本号还没被写入或你明确要发布下一个版本时，才重新使用默认 patch 部署。

部署脚本完成后必须看到：

```text
部署成功: version=<版本号> commit=<commit>
```

然后从本机再检查一次线上健康状态：

```powershell
curl.exe --noproxy "*" -fsS http://159.75.92.235:27890/health
```

### 3.3 回滚

```powershell
# 列出可回滚版本
& 'C:\Program Files\Git\bin\bash.exe' scripts/rollback.sh

# 回滚到指定版本
& 'C:\Program Files\Git\bin\bash.exe' scripts/rollback.sh 1.0.0
```

回滚脚本会切换软链接、重启对应 release 的容器，并更新 `manifest.json` 的 `current` 指针。

> [!important]
> 代码回滚不需要恢复数据库。只有确认数据库结构或数据被错误修改时，才使用数据库备份恢复。

## 四、手动部署（备用）

如果不使用脚本，可继续按以下步骤手动操作。

### 4.1 部署前检查

在本地项目目录执行：

```powershell
npm test
git status --short
git log -1 --oneline
```

要求：

- 测试全部通过。
- 确认待部署 commit 正确。
- `.env` 不得出现在 Git 状态或归档文件中。

生成只包含 Git 已跟踪文件的发布包：

```powershell
$commit = git rev-parse --short HEAD
git archive --format=tar --output ".runtime/table-extraction-$commit.tar" HEAD
```

上传到 VPS：

```powershell
scp -i "$HOME\.ssh\openclaw.pem" `
  ".runtime/table-extraction-$commit.tar" `
  "ubuntu@159.75.92.235:/tmp/"
```

## 五、部署前备份

登录 VPS：

```powershell
ssh -i "$HOME\.ssh\openclaw.pem" ubuntu@159.75.92.235
```

确认生产配置灾备存在：

```bash
sudo test -s /opt/table-extraction-shared/.env
sudo stat -c '%U:%G %a %n' /opt/table-extraction-shared/.env
```

预期权限：

```text
root:root 600 /opt/table-extraction-shared/.env
```

创建数据库备份：

```bash
sudo bash -c '
  set -a
  source /opt/table-extraction-shared/.env
  set +a

  stamp=$(date +%Y%m%d-%H%M%S)
  backup="/opt/table-extraction-backups/database-$stamp.sql.gz"

  docker exec e9f712e-db-1 \
    pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" \
    | gzip >"$backup"

  chmod 600 "$backup"
  gzip -t "$backup"
  test "$(stat -c %s "$backup")" -gt 1024
  echo "$backup"
'
```

所有检查通过后才能继续部署。

## 六、安全发布

```bash
commit="<本次 Git commit>"
archive="/tmp/table-extraction-$commit.tar"
release="/opt/table-extraction-releases/$commit"

sudo test -f "$archive"
sudo test -s /opt/table-extraction-shared/.env
sudo test ! -e "$release"

sudo install -d -m 755 "$release"
sudo tar -xf "$archive" -C "$release"
sudo install -m 600 -o root -g root \
  /opt/table-extraction-shared/.env \
  "$release/.env"
```

先检查 Compose 配置，不启动服务：

```bash
sudo docker compose \
  -p e9f712e \
  -f "$release/compose.yaml" \
  config >/dev/null
```

构建新应用镜像：

```bash
sudo docker compose \
  -p e9f712e \
  -f "$release/compose.yaml" \
  build app
```

只替换应用容器，不重建数据库：

```bash
sudo docker compose \
  -p e9f712e \
  -f "$release/compose.yaml" \
  up -d --no-deps app
```

> [!important]
> 必须始终使用 `-p e9f712e`，确保新 release 继续连接原来的网络、数据库容器和数据卷。

## 七、发布验证

检查容器：

```bash
sudo docker compose \
  -p e9f712e \
  -f "$release/compose.yaml" \
  ps
```

检查健康状态：

```bash
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:27890/health; then
    break
  fi
  sleep 2
done
```

预期结果：

```json
{"status":"ok","dependencies":{"database":"ok","r2":"ok"}}
```

还要人工检查：

1. 打开 `/live-data`，确认历史数据单存在。
2. 打开一张历史截图，确认 `R2_ENCRYPTION_KEY` 可以正常解密。
3. 上传测试截图，确认腾讯 OCR 可用。
4. 检查应用日志没有持续报错：

```bash
sudo docker logs --tail 100 e9f712e-app-1
```

验证完成后再切换当前版本软链接：

```bash
sudo ln -sfn "$release" /opt/table-extraction-current
```

## 八、手动回滚（备用）

找到上一个 release：

```bash
sudo ls -lt /opt/table-extraction-releases
```

指定需要回滚的版本：

```bash
previous="/opt/table-extraction-releases/<上一个 commit>"

sudo test -f "$previous/compose.yaml"
sudo test -s "$previous/.env"

sudo docker compose \
  -p e9f712e \
  -f "$previous/compose.yaml" \
  up -d --no-deps app

curl -fsS http://127.0.0.1:27890/health
sudo ln -sfn "$previous" /opt/table-extraction-current
```

回滚应用代码不需要恢复数据库。只有确认数据库结构或数据被错误修改时，才使用数据库备份恢复。

## 九、环境配置恢复

如果 release 中的 `.env` 丢失：

```bash
release="/opt/table-extraction-releases/<commit>"

sudo install -m 600 -o root -g root \
  /opt/table-extraction-shared/.env \
  "$release/.env"
```

如果 `/opt/table-extraction-shared/.env` 也丢失：

1. 从离线密码管理器恢复配置。
2. 数据库账号可从仍在运行的 PostgreSQL 容器核对。
3. R2 S3 Access Key 可以轮换，不影响已有对象。
4. `R2_ENCRYPTION_KEY` 必须恢复原值，否则历史截图无法解密。
5. 找不到旧 `R2_ENCRYPTION_KEY` 时，可以生成新密钥恢复后续上传，但旧截图需要重新上传。

生成新的加密密钥：

```bash
openssl rand -base64 32
```

该命令只适用于确定旧密钥无法恢复、并接受旧截图不可解密的情况。

## 十、部署完成清理

确认新版本稳定后：

```bash
rm -f "/tmp/table-extraction-$commit.tar"
```

只保留最近几个 release。删除旧 release 前必须确认：

- 不是 `/opt/table-extraction-current` 指向的版本。
- 至少保留一个可用的回滚版本。
- 不删除 `/opt/table-extraction-shared` 和 `/opt/table-extraction-backups`。
