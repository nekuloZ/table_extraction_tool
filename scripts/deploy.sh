#!/usr/bin/env bash
# 直播运营工作台生产部署脚本
# 用法：
#   ./scripts/deploy.sh              # 自动递增 patch 版本
#   ./scripts/deploy.sh patch        # 同上
#   ./scripts/deploy.sh minor        # 递增 minor
#   ./scripts/deploy.sh major        # 递增 major
#   ./scripts/deploy.sh 1.2.3        # 使用指定版本号

set -euo pipefail

cd "$(dirname "$0")/.."

DEPLOY_KEY="${DEPLOY_KEY:-$HOME/.ssh/openclaw.pem}"
VPS_USER="${VPS_USER:-ubuntu}"
VPS_HOST="${VPS_HOST:-159.75.92.235}"
VPS_PORT="${VPS_PORT:-27890}"
PROJECT="${COMPOSE_PROJECT:-e9f712e}"

version_input="${1:-patch}"

bump_version() {
  local current="$1"
  local part="$2"
  local major minor patch

  IFS='.' read -r major minor patch <<< "$current"

  case "$part" in
    major)
      major=$((major + 1))
      minor=0
      patch=0
      ;;
    minor)
      minor=$((minor + 1))
      patch=0
      ;;
    patch)
      patch=$((patch + 1))
      ;;
    *)
      echo "Unknown bump part: $part" >&2
      exit 1
      ;;
  esac

  echo "$major.$minor.$patch"
}

current_version="$(cat VERSION | tr -d '[:space:]')"

if [[ "$version_input" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  new_version="$version_input"
elif [[ "$version_input" == "patch" || "$version_input" == "minor" || "$version_input" == "major" ]]; then
  new_version="$(bump_version "$current_version" "$version_input")"
else
  echo "用法：$0 [patch|minor|major|X.Y.Z]" >&2
  exit 1
fi

echo "当前版本: $current_version -> 新版本: $new_version"

# 更新版本文件并提交
require_clean_release_tree() {
  local changes
  changes="$(git status --porcelain --untracked-files=normal)"
  if [[ -n "$changes" ]]; then
    echo "发布工作树不干净；请在独立、已提交的发布树验证部署。未自动清理或提交业务修改。" >&2
    exit 1
  fi
}
require_clean_release_tree
echo "$new_version" > VERSION
git add VERSION
if ! git diff --cached --quiet -- VERSION; then
  git commit -m "chore(release): bump version to $new_version"
fi

commit="$(git rev-parse --short HEAD)"
full_commit="$(git rev-parse HEAD)"

echo "部署 commit: $commit ($full_commit)"

# 预检查
git status --short
npm run build:dashboard
npm run test:serial
require_clean_release_tree
if [[ "$(git rev-parse HEAD)" != "$full_commit" ]]; then
  echo "验证期间 HEAD 已变化，请重新验证固定提交后部署。" >&2
  exit 1
fi

mkdir -p .runtime
git archive --format=tar --output ".runtime/table-extraction-$commit.tar" "$full_commit"
remote_script=".runtime/table-extraction-deploy-$commit.sh"
cat > "$remote_script" <<'REMOTE'
#!/usr/bin/env bash
set -euo pipefail

version="$1"
commit="$2"
full_commit="$3"
project="$4"
port="$5"

archive="/tmp/table-extraction-$commit.tar"
release="/opt/table-extraction-releases/$commit"
manifest="/opt/table-extraction-releases/manifest.json"

sudo test -f "$archive"
sudo test -s /opt/table-extraction-shared/.env
sudo test ! -e "$release"

# 备份数据库
sudo bash -s "$project" <<'DB'
set -euo pipefail
project="$1"
set -a
source /opt/table-extraction-shared/.env
set +a
stamp=$(date +%Y%m%d-%H%M%S)
backup="/opt/table-extraction-backups/database-$stamp.sql.gz"
docker exec "${project}-db-1" pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip >"$backup"
chmod 600 "$backup"
gzip -t "$backup"
test "$(stat -c %s "$backup")" -gt 1024
echo "数据库备份: $backup"
DB

# 解压 release
sudo install -d -m 755 "$release"
sudo tar -xf "$archive" -C "$release"
sudo install -m 600 -o root -g root /opt/table-extraction-shared/.env "$release/.env"

# 写入版本信息
printf '%s\n' "$version" | sudo tee "$release/VERSION.deploy" >/dev/null

# 构建并启动
sudo docker compose -p "$project" -f "$release/compose.yaml" config >/dev/null
sudo docker compose -p "$project" -f "$release/compose.yaml" build app
sudo docker compose -p "$project" -f "$release/compose.yaml" up -d --no-deps app

# 健康检查
healthy=false
for _ in $(seq 1 30); do
  if curl -fsS --connect-timeout 3 --max-time 5 "http://127.0.0.1:$port/health"; then
    healthy=true
    break
  fi
  sleep 2
done
if [[ "$healthy" != true ]]; then
  echo "健康检查失败；未切换 release 链接或 manifest。新容器已启动，请检查并按部署文档回滚。" >&2
  exit 1
fi

# 切换当前版本软链接
sudo ln -sfn "$release" /opt/table-extraction-current

# 更新 manifest
previous_version="$(test -f "$manifest" && sudo python3 -c 'import json,sys; print(json.load(sys.stdin).get("current",{}).get("version","null"))' <"$manifest" || echo 'null')"
sudo python3 - "$manifest" "$version" "$commit" "$full_commit" "$release" "$previous_version" <<'PY'
import json, sys, datetime
manifest, version, commit, full_commit, release, previous_version = sys.argv[1:7]

entry = {
    "version": version,
    "commit": commit,
    "full_commit": full_commit,
    "release_dir": release,
    "deployed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "previous_version": previous_version if previous_version != "null" else None,
}

try:
    with open(manifest, "r", encoding="utf-8") as f:
        data = json.load(f)
except FileNotFoundError:
    data = {"current": None, "history": []}

history = [h for h in data.get("history", []) if h.get("version") != version]
current = data.get("current")
if current and current.get("version") != version:
    history.insert(0, current)

data["current"] = entry
data["history"] = history

with open(manifest, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)

import os
os.chmod(manifest, 0o644)
PY

# 清理上传的临时包和远程脚本
rm -f "$archive" "/tmp/table-extraction-deploy-$commit.sh"

echo "部署成功: version=$version commit=$commit"
sudo docker compose -p "$project" -f "$release/compose.yaml" ps
REMOTE

# 上传
echo "上传发布包到 VPS..."
scp -i "$DEPLOY_KEY" ".runtime/table-extraction-$commit.tar" "$VPS_USER@$VPS_HOST:/tmp/"
scp -i "$DEPLOY_KEY" "$remote_script" "$VPS_USER@$VPS_HOST:/tmp/table-extraction-deploy-$commit.sh"

# 远程部署
# 受限终端可能会在镜像构建完成前中断本地 SSH；异步模式让 VPS 自行完成构建，
# 调用方再通过 manifest 和健康检查确认实际切换。默认仍保持同步发布行为。
if [[ "${DEPLOY_ASYNC:-0}" == "1" ]]; then
  ssh -i "$DEPLOY_KEY" "$VPS_USER@$VPS_HOST" \
    "nohup bash /tmp/table-extraction-deploy-$commit.sh '$new_version' '$commit' '$full_commit' '$PROJECT' '$VPS_PORT' >/tmp/table-extraction-deploy-$commit.log 2>&1 < /dev/null & echo \$!"
  echo "远程部署已后台启动；请通过 manifest 和 /health 确认发布完成。"
else
  ssh -i "$DEPLOY_KEY" "$VPS_USER@$VPS_HOST" \
    "bash /tmp/table-extraction-deploy-$commit.sh '$new_version' '$commit' '$full_commit' '$PROJECT' '$VPS_PORT'"
fi

rm -f ".runtime/table-extraction-$commit.tar"
rm -f "$remote_script"

echo "本地发布包已清理"
echo "生产地址: http://$VPS_HOST:$VPS_PORT"
