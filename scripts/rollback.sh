#!/usr/bin/env bash
# List registered releases, or roll back to an unambiguous version / Git commit.
# Prepared compatible releases must be verified and registered before selection.
set -euo pipefail
cd "$(dirname "$0")/.."
DEPLOY_KEY="${DEPLOY_KEY:-$HOME/.ssh/openclaw.pem}"
VPS_USER="${VPS_USER:-ubuntu}"
VPS_HOST="${VPS_HOST:-159.75.92.235}"
VPS_PORT="${VPS_PORT:-27890}"
PROJECT="${COMPOSE_PROJECT:-e9f712e}"
selector="${1:-list}"
if [[ "$selector" != list && ! "$selector" =~ ^([0-9]+\.[0-9]+\.[0-9]+|[a-f0-9]{7,40})$ ]]; then
  echo '用法: rollback.sh [版本号|Git提交]；版本重复时必须使用提交' >&2
  exit 1
fi
[[ "$PROJECT" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || exit 1
[[ "$VPS_PORT" =~ ^[1-9][0-9]{0,4}$ ]] && (( VPS_PORT <= 65535 )) || exit 1

ssh -i "$DEPLOY_KEY" "$VPS_USER@$VPS_HOST" bash -s -- "$selector" "$PROJECT" "$VPS_PORT" <<'REMOTE'
set -euo pipefail
selector="$1"
project="$2"
port="$3"
manifest=/opt/table-extraction-releases/manifest.json
current_link=/opt/table-extraction-current
if [[ "$selector" == list ]]; then
  python3 - "$manifest" <<'PY_LIST'
import json,sys
with open(sys.argv[1],encoding='utf-8') as f: data=json.load(f)
for kind,items in [('current',[data.get('current',{})]),('history',data.get('history',[]))]:
    for item in items:
        print(kind,item.get('version'),item.get('full_commit') or item.get('commit'),item.get('release_dir'))
PY_LIST
  exit 0
fi
selected="$(mktemp /tmp/table-extraction-rollback.XXXXXX)"
prepared=''
trap 'rm -f -- "$selected"; if [[ -n "$prepared" ]]; then sudo rm -f -- "$prepared"; fi' EXIT
python3 - "$manifest" "$selector" "$selected" <<'PY_SELECT'
import hashlib,json,pathlib,re,sys
manifest,selector,output=sys.argv[1:]
raw=pathlib.Path(manifest).read_bytes()
data=json.loads(raw)
by_version=bool(re.fullmatch(r'\d+\.\d+\.\d+',selector))
matches={}
for item in [data.get('current',{})]+data.get('history',[]):
    commit=str(item.get('full_commit') or item.get('commit') or '')
    if (item.get('version')==selector if by_version else commit.startswith(selector)):
        if not re.fullmatch(r'[a-f0-9]{7,40}',commit): raise SystemExit('INVALID_COMMIT')
        release=pathlib.PurePosixPath(str(item.get('release_dir','')))
        if release.parent!=pathlib.PurePosixPath('/opt/table-extraction-releases') or not re.fullmatch(r'[a-f0-9]{7,40}',release.name) or not commit.startswith(release.name):
            raise SystemExit('INVALID_RELEASE_PATH')
        matches[(commit,str(release))]=item
if len(matches)!=1: raise SystemExit('TARGET_NOT_FOUND' if not matches else 'AMBIGUOUS_TARGET_USE_COMMIT')
target=next(iter(matches.values()))
pathlib.Path(output).write_text(json.dumps({'target':target,'manifest_sha256':hashlib.sha256(raw).hexdigest()}),encoding='utf-8')
PY_SELECT
release="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["target"]["release_dir"])' "$selected")"
[[ "$(readlink -f "$release")" == "$release" ]] || { echo '目标目录不能是重定向路径' >&2; exit 1; }
sudo test -f "$release/compose.yaml"
sudo test -f "$release/Dockerfile"
sudo test -s "$release/.env" || { echo '目标 release 配置未准备好；未自动复制凭据' >&2; exit 1; }

# IMAGE_START
# Rebuild from the selected directory: default Compose image tags are shared.
sudo docker compose -p "$project" -f "$release/compose.yaml" build app
target_image="$(sudo docker image inspect "${project}-app" --format '{{.Id}}')"
[[ "$target_image" == sha256:* ]] || { echo '无法确认目标镜像' >&2; exit 1; }
sudo docker compose -p "$project" -f "$release/compose.yaml" up -d --no-deps --no-build app
container="$(sudo docker compose -p "$project" -f "$release/compose.yaml" ps -q app)"
[[ -n "$container" ]] || { echo '目标容器未启动' >&2; exit 1; }
actual_image="$(sudo docker inspect --format '{{.Image}}' "$container")"
[[ "$actual_image" == "$target_image" ]] || { echo '运行镜像与目标构建不一致' >&2; exit 1; }
# IMAGE_END

# HEALTH_START
healthy=0
for i in $(seq 1 30); do
  if curl -fsS --connect-timeout 3 --max-time 5 "http://127.0.0.1:$port/health"; then
    healthy=1
    break
  fi
  sleep 2
done
if [[ "$healthy" != 1 ]]; then
  echo '回滚健康检查失败；未更新发布标记。容器可能已切换，需人工检查运行状态。' >&2
  exit 1
fi
# HEALTH_END
[[ "$(sudo docker inspect --format '{{.Image}}' "$container")" == "$target_image" ]] || exit 1
prepared="$(sudo mktemp /opt/table-extraction-releases/.rollback-manifest.XXXXXX)"
sudo python3 - "$manifest" "$selected" "$prepared" <<'PY_PROMOTE'
import datetime,hashlib,json,os,pathlib,sys
manifest,selected,output=sys.argv[1:]
raw=pathlib.Path(manifest).read_bytes()
receipt=json.loads(pathlib.Path(selected).read_bytes())
if hashlib.sha256(raw).hexdigest()!=receipt['manifest_sha256']: raise SystemExit('MANIFEST_CHANGED_RECHECK_REQUIRED')
data=json.loads(raw)
target=dict(receipt['target'])
def identity(item): return (item.get('full_commit') or item.get('commit'),item.get('release_dir'))
if not any(identity(item)==identity(target) for item in [data.get('current',{})]+data.get('history',[])):
    raise SystemExit('TARGET_REMOVED')
current=data.get('current',{})
history=[item for item in data.get('history',[]) if identity(item) not in (identity(target),identity(current))]
if current and identity(current)!=identity(target): history.insert(0,current)
target['rolled_back_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
data.update(current=target,history=history)
with open(output,'w',encoding='utf-8') as f:
    json.dump(data,f,indent=2,ensure_ascii=False)
    f.flush()
    os.fsync(f.fileno())
PY_PROMOTE
# Publish only after both the target image and health pass, and JSON is prepared.
previous_link="$(readlink "$current_link")"
sudo chmod --reference="$manifest" "$prepared"
sudo chown --reference="$manifest" "$prepared"
sudo ln -sfn "$release" "$current_link"
if ! sudo mv -f -- "$prepared" "$manifest"; then
  sudo ln -sfn "$previous_link" "$current_link" || echo '发布指针恢复失败，请人工核对' >&2
  echo '回滚标记提交失败，未报告成功，请核对实际容器与发布状态' >&2
  exit 1
fi
prepared=''
echo "回滚成功: target=$selector release=$release image=$target_image"
REMOTE
