# 发布检查清单

更新日期：2026-07-06

本文档是部署前的最后核对清单。详细步骤以 [部署与回滚](deployment.md) 为准。

## 1. 提交前

- [ ] 本次改动范围和用户需求一致，没有顺手带无关模块。
- [ ] 未提交的插件、实验文件、缓存目录不会进入部署包。
- [ ] `.env`、Token、Secret 没有出现在 Git 状态或 diff 中。
- [ ] 涉及数据口径时已更新 `docs/data-contract.md`。
- [ ] 涉及 API 时已更新 `docs/api-contract.md`。
- [ ] 涉及 UI 时已检查 `design.md`。
- [ ] 涉及模块边界时已更新 `docs/modules/*`。

## 2. 测试

- [ ] 已按 [测试矩阵](testing.md) 跑对应模块测试。
- [ ] 需要时已运行 `npm run build:dashboard`。
- [ ] 部署前已确认 `npm test` 可通过，或知道失败来自不应发布的本地草稿。
- [ ] 前端视觉/交互已用浏览器验证核心页面。
- [ ] 若改动共享表格 presentation：已验证未接入 profile 的默认调用不变；固定 Demo 的 Light/Dark、桌面/移动截图与几何断言已通过。
- [ ] 若改动同行运营账本：已确认父表时段单场均值、顶部时间/实际品类联动、单一三态排序图标、父子表内外网格，以及移动端展开后的横向滚动；截图已由需求方确认。

## 3. Git 状态

```powershell
git status --short
git log -1 --oneline
```

要求：

- 待部署功能必须已经提交。
- 部署脚本只会打包 `HEAD`。
- 未提交改动如果会导致全量测试失败，要先 stash 或拆走，部署后再恢复。
- 插件改动只有在明确要求“部署插件”时才进入发布范围。

## 4. 部署

Windows / Codex 环境使用 Git for Windows Bash：

```powershell
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh
```

如果脚本已经写入并提交了 `VERSION`，但后续失败，重试时用固定版本号：

```powershell
$version = (Get-Content VERSION).Trim()
& 'C:\Program Files\Git\bin\bash.exe' scripts/deploy.sh $version
```

不要失败后直接再次 patch 部署，否则可能无意义递增版本号。

## 5. 部署后

必须看到：

```text
部署成功: version=<版本号> commit=<commit>
```

再从本机检查：

```powershell
curl.exe --noproxy "*" -fsS http://159.75.92.235:27890/health
```

预期：

```json
{"status":"ok","dependencies":{"database":"ok","r2":"ok"}}
```

## 6. 失败处理

- 测试失败：先定位失败模块，不继续上传。
- 上传或远程构建失败：固定当前版本号重跑。
- 健康检查失败：不要切换或继续清理，按 `deployment.md` 回滚。
- 数据库问题：优先使用部署前备份，不能删除 volume。

## 7. 禁止事项

- 不执行 `docker compose down -v`。
- 不删除 `/opt/table-extraction-shared`。
- 不删除数据库 volume。
- 不删除 R2 加密密钥。
- 不把 `.env` 打包、提交或粘贴。
