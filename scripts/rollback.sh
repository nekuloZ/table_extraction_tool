#!/usr/bin/env bash
# 直播运营工作台生产回滚脚本
# 用法：
#   ./scripts/rollback.sh              # 列出可回滚版本
#   ./scripts/rollback.sh 1.0.0        # 回滚到指定版本

set -euo pipefail

cd "$(dirname "$0")/.."

DEPLOY_KEY="${DEPLOY_KEY:-$HOME/.ssh/openclaw.pem}"
VPS_USER="${VPS_USER:-ubuntu}"
VPS_HOST="${VPS_HOST:-159.75.92.235}"
VPS_PORT="${VPS_PORT:-27890}"
PROJECT="${COMPOSE_PROJECT:-e9f712e}"

target_version="${1:-}"

list_versions() {
  ssh -i "$DEPLOY_KEY" "$VPS_USER@$VPS_HOST" "
set -euo pipefail
manifest=/opt/table-extraction-releases/manifest.json

if [ ! -f \"\$manifest\" ]; then
  echo '未找到 manifest，无法列出版本' >&2
  exit 1
fi

current=\$(python3 -c '
import json,sys
with open(sys.argv[1]) as f: m=json.load(f)
c=m.get(\"current\",{})
print(f\"当前: {c.get(\"version\")} ({c.get(\"commit\")})  {c.get(\"deployed_at\")}\")
' \"\$manifest\")

echo \"\$current\"
echo \"--- 历史版本 ---\"

python3 -c '
import json,sys
with open(sys.argv[1]) as f: m=json.load(f)
for h in reversed(m.get(\"history\", [])):
    print(f\"{h.get(\"version\")}  {h.get(\"commit\")}  {h.get(\"deployed_at\")}\")
' \"\$manifest\"
"
}

if [ -z "$target_version" ]; then
  list_versions
  exit 0
fi

# 执行回滚
ssh -i "$DEPLOY_KEY" "$VPS_USER@$VPS_HOST" "
set -euo pipefail

version='$target_version'
manifest=/opt/table-extraction-releases/manifest.json
project='$PROJECT'
port='$VPS_PORT'

if [ ! -f \"\$manifest\" ]; then
  echo '未找到 manifest，无法回滚' >&2
  exit 1
fi

release=\$(python3 -c '
import json,sys
version=sys.argv[2]
with open(sys.argv[1]) as f: m=json.load(f)
candidates=[m.get(\"current\",{})] + list(reversed(m.get(\"history\", [])))
for c in candidates:
    if c.get(\"version\") == version:
        print(c.get(\"release_dir\"))
        break
else:
    print(\"VERSION_NOT_FOUND\")
' \"\$manifest\" \"\$version\")

if [ \"\$release\" = \"VERSION_NOT_FOUND\" ] || [ -z \"\$release\" ]; then
  echo \"未找到版本: \$version\" >&2
  echo \"可用版本：\" >&2
  python3 -c '
import json,sys
with open(sys.argv[1]) as f: m=json.load(f)
candidates=[m.get(\"current\",{})] + list(reversed(m.get(\"history\", [])))
for c in candidates:
    print(f\"  {c.get(\"version\")}  {c.get(\"commit\")}\")
' \"\$manifest\" >&2
  exit 1
fi

if [ ! -f \"\$release/compose.yaml\" ]; then
  echo \"release 目录不完整: \$release\" >&2
  exit 1
fi

if [ ! -f \"\$release/.env\" ]; then
  echo \"恢复 .env 到 release\" >&2
  sudo install -m 600 -o root -g root /opt/table-extraction-shared/.env \"\$release/.env\"
fi

echo \"回滚到版本 \$version: \$release\"

sudo docker compose -p \"\$project\" -f \"\$release/compose.yaml\" up -d --no-deps app

for i in \$(seq 1 30); do
  if curl -fsS http://127.0.0.1:\$port/health; then
    break
  fi
  sleep 2
done

sudo ln -sfn \"\$release\" /opt/table-extraction-current

python3 -c '
import json,sys
version=sys.argv[2]
with open(sys.argv[1], \"r\") as f: m=json.load(f)
current=m.get(\"current\",{})
# 把目标版本移回 current，原 current 放入 history
new_history=[h for h in m.get(\"history\",[]) if h.get(\"version\")!=version]
if current.get(\"version\") != version:
    new_history.insert(0, current)
m[\"history\"]=new_history
candidates=[current] + list(reversed(m.get(\"history\", [])))
for c in candidates:
    if c.get(\"version\")==version:
        m[\"current\"]=c
        break
with open(sys.argv[1], \"w\") as f: json.dump(m, f, indent=2)
' \"\$manifest\" \"\$version\"

echo \"回滚成功: version=\$version\"
sudo docker compose -p \"\$project\" -f \"\$release/compose.yaml\" ps
"

echo "生产地址: http://$VPS_HOST:$VPS_PORT"
