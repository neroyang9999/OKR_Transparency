# Cloud Run 发布流程

这份文档是 OKR Transparency App 的生产发布 runbook。目标是把“最近已合并的 PR + 版本号”安全发布到 Cloud Run，并在切流前验证候选修订。

## 生产环境固定信息

- GCP project：`knowledge-base-496322`
- Cloud Run service：`okr-transparency-app`
- Region：`us-west1`
- Artifact Registry：`us-west1-docker.pkg.dev/knowledge-base-496322/unitx-internal/okr-transparency-app`
- 对外生产 URL：`https://okr-transparency.unitxlabs.com/`
- Cloud Run 原始 URL：`https://okr-transparency-app-403984849396.us-west1.run.app/`
- 生产认证：IAP；测试账号通常为 `xinyang.yang@unitxlabs.com`
- 生产存储：Firestore
- 扩缩容：`min-instances=1` / `max-instances=3` / `concurrency=80`（`cpu:1` / `memory:1Gi`）

团队 OKR 和填报数据保存在 Firestore。构建和切换镜像不会迁移、覆盖或删除 Firestore 数据。工程总表的只读快照随私有镜像发布。

## 发布前检查

在仓库根目录执行：

```powershell
git fetch origin
git log origin/main -12 --oneline --decorate
git status -sb
```

确认：

1. 最近要发布的 PR 已经合入 `origin/main`，记录合并提交 SHA。
2. 工作区中的本地演示数据、`.claude/`、压缩包等无关文件不会进入构建上下文。
3. `okr-transparency-app/package.json` 和 `package-lock.json` 版本一致。
4. 发布提交已经推送到 GitHub `main`。正式发布建议同时创建并推送匹配的 Git tag；tag 是追溯凭证，不是 Cloud Run 发布的技术前置条件。

版本发布文件只应包括：

- `okr-transparency-app/package.json`
- `okr-transparency-app/package-lock.json`
- `okr-transparency-app/CHANGELOG.md`

建议在发布提交前运行：

```powershell
cd .\okr-transparency-app
npm test
npm run lint
npm run build
```

## 基础设施的边界

本流程只换镜像和切流量，**不改基础设施，也不迁移/覆盖/删除 Firestore 数据。**

Cloud Run 服务本身、IAP、IAM、Secret、环境变量、扩缩容参数、Artifact Registry 是用
`deploy/scripts/provisioning/` 里的 gcloud 脚本建立的（产出当前配置的是 `okr_finish_prod.sh`）。
要改这些，改脚本并走 PR，不要在控制台里手工改 —— 否则又会出现一份没人能 review 的线上状态。

## 改扩缩容参数：流量是钉死的，必须补一步切流量

这个 service 的 traffic 块把 `percent: 100` 显式钉在具体 `revisionName` 上，**不是**
`latestRevision: true`（服务上还挂着十几个 tag 化 revision）。

后果：任何改 revision 模板的操作 —— `--min-instances`、`--cpu`、`--memory`、改环境变量 ——
只会**新建一个拿不到流量的 revision**，生产继续跑旧配置。

**这个坑的恶劣之处在于 gcloud 的输出看起来完全正常。** 2026-09-03 实际踩到：跑完
`gcloud run services update --min-instances=1` 后 gcloud 打印

```text
revision okr-transparency-app-v086-pr29-pr30-17a6465 has been deployed and is serving 100 percent of traffic
```

那个名字是**当前 serving 的旧 revision**，不是它刚建的那个。而 `describe --format=export`
里模板确实写着 `minScale: '1'`，看配置 diff 也像成功了。

正确做法是两步，并且按本文的命名习惯给 revision 起可追溯的名字：

```bash
# 1) 建带新配置的 0 流量 revision
gcloud run services update okr-transparency-app \
  --project=knowledge-base-496322 --region=us-west1 \
  --min-instances=1 \
  --revision-suffix=<发布tag>-min1 \
  --no-traffic

# 2) 切流量过去（不做这步等于没改）
gcloud run services update-traffic okr-transparency-app \
  --project=knowledge-base-496322 --region=us-west1 \
  --to-revisions=okr-transparency-app-<发布tag>-min1=100
```

### 验证要查 serving revision，不要查 service 模板

```bash
SERVING=$(gcloud run services describe okr-transparency-app --region us-west1 \
  --project knowledge-base-496322 \
  --format='value(status.traffic.filter("percent=100").extract("revisionName").flatten())')
gcloud run revisions describe "$SERVING" --region us-west1 --project knowledge-base-496322 \
  --format="value(metadata.annotations['autoscaling.knative.dev/minScale'])"
```

### 验证 min-instances 生效：别看 `instance_count`

`run.googleapis.com/container/instance_count` **不上报 min-instance 常驻的实例**（active 和
idle 都是 0），会让人误判成没生效。看这两个：

- `run.googleapis.com/container/billable_instance_time` —— 持续为 `1.00` 即 1 个实例常驻在计费；
- revision 的 status 条件里的 `MinInstancesProvisioned`。

```bash
gcloud run revisions describe <REVISION> --region us-west1 --project knowledge-base-496322 \
  --format='value(status.conditions)' | tr ';' '\n' | grep -i mininstances
```

### 日常发版不会带掉 min-instances

第 4 步的 `gcloud run deploy` 不带 `--min-instances`，会从 service 模板继承当前值；第 6 步
切流量后旧 revision 自动缩到零（已验证不会双份计费）。所以按本文流程发版是安全的，
**不需要**每次重新指定扩缩容参数。

## 1. 准备干净主线

使用精确的合并提交构建，避免把本地未提交文件带进镜像。Cloud Shell 示例：

```bash
rm -rf /tmp/okr-release
git clone https://github.com/neroyang9999/OKR_Transparency.git /tmp/okr-release
cd /tmp/okr-release
git checkout <MERGE_COMMIT_SHA>
cd okr-transparency-app
git rev-parse HEAD
grep '"version"' package.json | head
```

`<MERGE_COMMIT_SHA>` 必须是已经合入 `main` 的提交，例如 `7eca76f`。

## 2. 确保 Cloud Shell 账号有效

Cloud Shell 可能显示已连接，但 gcloud 仍没有 active account。部署前检查：

```bash
gcloud auth list
gcloud config get-value account
```

如果没有 active account，而 `gcloud auth list` 能看到公司账号，选择它：

```bash
gcloud config set account xinyang.yang@unitxlabs.com
```

如果账号完全不存在，需要在 Cloud Shell 中完成交互式登录：

```bash
gcloud auth login xinyang.yang@unitxlabs.com
```

不要把 OAuth code、密码或 token 写入文档、命令历史或聊天记录。

## 3. 构建并推送镜像

从 v0.9.1 起，快照源目录还需包含 `history-translations.json`，用完整原文作为键，另一种语言的译文作为值。打包时会逐条检查季度计划的双语覆盖。复用旧快照时请选择包含该文件的版本。

从 v0.9.0 起，在干净的应用目录内准备工程总表快照。用 `node scripts/package-engineering-snapshots.mjs <审核过的快照源目录绝对路径>` 生成 `engineering-snapshots/`，或复用上次私有发布中已核验的同名目录。检查清单和季度范围，确认没有模拟填报。缺少清单会关闭工程总表。不要提交快照、原始月报或本地预览目录到 Git，也不要把它们放进 public。仅在受控的私有构建环境中打包。

tag 要同时包含版本、PR 范围和提交 SHA，便于追溯：

先替换下面 3 个变量，再执行后续命令。`VERSION_ID` 建议使用不含点号的短版本，例如 `v082`；`PR_ID` 写本次包含的 PR 范围，例如 `pr19-pr20`。

```bash
VERSION_ID="vXYZ"
PR_ID="prN"
MERGE_COMMIT_SHA="<MERGE_COMMIT_SHA>"
IMAGE_TAG="${VERSION_ID}-${PR_ID}-${MERGE_COMMIT_SHA}"
```

构建并推送：

```bash
gcloud builds submit \
  --ignore-file=.dockerignore \
  --project=knowledge-base-496322 \
  --config=cloudbuild.yaml \
  --substitutions=_TAG=${IMAGE_TAG} \
  .
```

`cloudbuild.yaml` 额外维护一个 `:deps-cache` tag：依赖层单独构建并推送，下一次构建在 `package-lock.json` 未变时复用它，跳过 `npm ci` 以及把 `node_modules` COPY 进 builder 阶段那一层。这个 tag 是构建缓存、不是发布产物，**不要**把它部署到 Cloud Run。

> 不要再用 `gcloud builds submit --tag=...`。那种形式没有缓存来源，每次从零构建全部层。

记录输出中的：

- Cloud Build ID
- `STATUS: SUCCESS`
- 镜像 digest

构建上下文必须是 `okr-transparency-app`，不要从包含本地业务数据的上级目录构建。`.dockerignore` 应排除 `data`。

想确认缓存是否命中，看 `build-deps` 这一步的耗时：命中在 10s 以内，未命中约 50s（`npm ci` 重跑）。

```bash
gcloud builds describe <BUILD_ID> \
  --project=knowledge-base-496322 \
  --format='table(steps[].id,steps[].timing.startTime,steps[].timing.endTime)'
```

`package-lock.json` 一变，`npm ci` 必然重跑，这是预期行为，不是缓存失效。

## 4. 创建 0 流量候选修订

```bash
gcloud run deploy okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --image=us-west1-docker.pkg.dev/knowledge-base-496322/unitx-internal/okr-transparency-app:${IMAGE_TAG} \
  --revision-suffix=${IMAGE_TAG} \
  --no-traffic \
  --tag=${IMAGE_TAG}
```

命令成功后会返回候选 URL，格式为：

```text
https://${IMAGE_TAG}---okr-transparency-app-exfisl5cna-uw.a.run.app
```

## 5. 候选冒烟验证

在已经登录 IAP 的浏览器中打开：

```text
https://${IMAGE_TAG}---okr-transparency-app-exfisl5cna-uw.a.run.app/map?period=2026-q3
```

至少确认：

- 页头显示目标版本，例如 `v0.8.2`；
- 登录身份是预期账号；
- `/map?period=2026-q3` 能加载；
- Objective 数量、团队分组、个人 OKR 和进度数据正常；
- 没有 IAP 登录循环、500、空白页或 API 错误。

候选失败时停止，不要切流；修复后使用新的 tag 和 revision suffix 重做候选。

## 6. 切换 100% 生产流量

确认候选冒烟通过且 active account 有效后执行：

```bash
gcloud run services update-traffic okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --to-revisions=okr-transparency-app-${IMAGE_TAG}=100
```

随后在对外生产 URL 上重新验证同一页面：

```text
https://okr-transparency.unitxlabs.com/map?period=2026-q3
```

也可以检查流量归属：

```bash
gcloud run services describe okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --format='value(status.traffic)'
```

## 7. 回滚

保留上一版本 revision，不要立即删除。出现线上错误时，将流量切回已验证的 revision：

```bash
gcloud run services update-traffic okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --to-revisions=<PREVIOUS_REVISION>=100
```

例如 `okr-transparency-app-v081-pr18-02850ae` 是 `v0.8.1` 的回滚修订。

## 发布记录模板

每次发布至少记录：

```text
版本：vX.Y.Z
包含 PR：#...
主线提交：...
Cloud Build：...
镜像 digest：...
候选 revision：...
候选冒烟：通过 / 失败
生产 revision：...
生产流量：100%
回滚 revision：...
数据：Firestore 未迁移、未修改
```
