# OKR 更新与 Cloud Run 发布流程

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

### 2027 Q1 总表接入工作台

接入是独立的 L3 生产数据操作。发布和浏览页面均不会触发导入。先按下方门槛完成恢复演练、备份和审批。在隔离环境验证管理员接入、TL 承接、负责人单次填报和跨页回读。接入前暂停旧版 Q1 编辑并等待在途保存完成，核对季度组织、唯一 TL、私有快照和旧库。已有旧版 Q1 团队周期、发布记录、草稿或进展时停止，保留原数据并单独规划合并。

获准后由超级管理员在管理后台的周期状态中找到历史季度 2027 Q1，点击「接入季度工作台」并确认。接入只读取私有快照中的计划和翻译，工作台以一个新季度版本和索引原子提交。核对目录中只有一个 Q1，处于制定中，目标、KR、原负责人、基线、节点、原文和修订与快照一致。核对 Q4 和往季未变。接入后以工作台为准，换镜像不会重导。TL 在「团队 OKR → 从总表承接」核对填报人，季度开始执行后，负责人在「我的行动」或团队页提交一次即可。

**回切限制**　接入前可按常规流程回切。接入后旧版 v0.12.1 会把同一季度识别为重复来源，禁止直接切回该版。遇到异常先暂停写入，使用已验证兼容工作台索引的版本修复，或另行获准后按演练方案恢复。恢复前先保全接入后的新增记录并核对其他季度，不得直接覆盖全库或删除索引。

## 每次更新

1. 从最新 main 创建分支。PR 写明需求、验收标准、影响范围、风险、验证和回退方法。不得直接推 main。仅文档、测试、流程改动无需升产品版本。
2. 产品改动在 [CHANGELOG](../CHANGELOG.md) 的 Unreleased 下新增一条具体的英文项目符号，或同步升级版本并写入新版本说明。发版时在应用目录用 `npm version X.Y.Z --no-git-tag-version` 同步两个包文件，将全部待发布内容归入唯一的 `## vX.Y.Z - YYYY-MM-DD`，保留空的 Unreleased。
3. 本地提交后在应用目录运行 `git fetch origin main --tags` 和 `node scripts/check-release.mjs --base "$(git merge-base HEAD origin/main)"`。CI 对 PR 合并结果和 main 推送检查版本、锁文件两处版本、更新说明，再运行 test、typecheck、lint、build 和工作区检查。分支必须跟上 main，verify 全绿后合并。主线失败时暂停发版。
4. 先合并，再给实际主线提交打标签。一个正式版本只对应一个 SHA。禁止移动旧标签。修复代码需新 PR 和新版本。仅重试相同产物时使用新的修订后缀。
5. 每次发布先核对 [生产台账](RELEASES.md) 最后实际服务修订与 Cloud Run 流量。若不符先补记。用 `git log --first-parent --oneline 上次生产SHA..HEAD` 汇总全部变更，包含跳过的版本。保存回切修订、镜像摘要和实际验证结果。配置发布也须验收和登记。

## 风险与数据恢复门槛

- L1 文案或样式，执行只读基线和受影响页面检查。
- L2 业务逻辑、计算、依赖或权限，增加相关回归、反向权限与兼容性测试。
- L3 数据结构、批量写入、迁移或恢复，必须先有覆盖变更前状态的可用恢复点、隔离恢复演练证据、旧版兼容结论及负责人。缺任一项停止。按本次包含的全部 PR 取最高等级。

每次涉及数据时重新读取生产库状态。核对项目、数据库、备份来源、READY 状态、到期时间和可恢复时间范围。权限不足、空结果或已过期均不能作为恢复凭证。

```bash
PROJECT=knowledge-base-496322
gcloud firestore databases describe --database='(default)' --project="$PROJECT" \
  --format='yaml(name,locationId,pointInTimeRecoveryEnablement,earliestVersionTime,versionRetentionPeriod)'
gcloud firestore backups schedules list --database='(default)' --project="$PROJECT"
gcloud firestore backups list --location=nam5 --project="$PROJECT" \
  --format='table(database,state,snapshotTime,expireTime)'
```

恢复演练须单独授权。在受控隔离库恢复选定备份或克隆选定时间点，禁止覆盖生产。核对季度、团队与个人记录数、抽样 KR、周报、月度数据和权限，使用拟回切镜像验证读写。记录恢复点、耗时、数据缺口和结论，清理副本前另行确认。切回程序不会撤销 Firestore 写入。业务快照不能替代全库恢复。

## 固定验收清单

每项记录环境、结果和脱敏证据。未涉及项写明理由。候选与正式域名均执行只读基线。候选可能连接生产，写入、删除、恢复及冲突测试只能用隔离库与测试账号。

- [ ] 登录与越权。IAP 身份、普通成员、TL 和管理员可见范围符合预期。
- [ ] Engineering 与地图。当前季度和历史季度切换正常，总表、月度、团队分组及数量与基线一致。
- [ ] 团队和个人。成员归属正确，个人及团队进度互不覆盖。
- [ ] My Actions。待办、风险、待发布数量及跳转正确。
- [ ] 中英文关键页面无空白、登录循环、500 或异常延迟。
- [ ] 隔离回归。创建、编辑、保存、发布、周报更新后重新读取，KR 和历史评分正确。
- [ ] 隔离保护。重复提交、过期编辑、冲突、删除保护、历史快照与恢复预览符合预期。
- [ ] 本次 PR 验收标准逐项通过。失败时停止切流或按回滚章节处理。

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
4. 发布提交已推送到 main，主线 CI 成功，正式版本必须有匹配的远端标签。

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
set -euo pipefail
WORK=$(mktemp -d)
git clone https://github.com/neroyang9999/OKR_Transparency.git "$WORK/repo"
cd "$WORK/repo/okr-transparency-app"
SHA=$(git rev-parse HEAD)
git checkout --detach "$SHA"
# 先核对 SHA 就是计划发布的合并点，gh 需要具备读取 Actions 的权限。
RUN=$(gh run list --workflow ci.yml --branch main --event push --commit "$SHA" --limit 1 --json databaseId --jq '.[0].databaseId')
test -n "$RUN" && test "$RUN" != null || exit 1
gh run view "$RUN" --exit-status
test "$(gh run view "$RUN" --json conclusion --jq .conclusion)" = success
node scripts/check-release.mjs --prepare
TAG=v$(node -p "require('./package.json').version")
# 仅在获准正式发布且确认版本正确后创建标签
if ! git show-ref --verify --quiet "refs/tags/$TAG"; then
  git tag -a "$TAG" "$SHA" -m "Release $TAG"
  git push origin "refs/tags/$TAG"
fi
node scripts/check-release.mjs --release
```

若 main 已有后续文档提交，需先通过版本 PR 准备新的发布点。禁止将旧版本标签重新指向新的提交。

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

从 v0.9.1 起，快照源目录还需包含 `history-translations.json`，用完整原文作为键，另一种语言的译文作为值。打包时会逐条检查季度计划的双语覆盖。从 v0.11.2 起，还需包含历史月报的完整偏差说明译文（含待核记录）和文字实绩译文。复用私有快照时应使用已核验的最新版本，并确认历史原始分数、待核标记和缺失记录未变。

从 v0.9.0 起，在干净的应用目录内准备工程总表快照。用 `node scripts/package-engineering-snapshots.mjs <审核过的快照源目录绝对路径>` 生成 `engineering-snapshots/`，或复用上次私有发布中已核验的同名目录。检查清单和季度范围，确认没有模拟填报。不要提交快照、原始月报或本地预览目录到 Git，也不要把它们放进 public。仅在受控的私有构建环境中打包。

打包脚本不会生成 `december-grants.json`（12 月填报授权名单），需从上次发布核验过的快照目录复制。构建镜像时先运行 `node scripts/check-snapshots.mjs`，提交构建前可在本地先跑一遍。

- 缺少 `manifest.json`、`history.json`、`history-progress.json`、`plan.json`、`q4-plan.json` 或 `december-grants.json`，或任一文件不是有效 JSON，构建直接失败。
- 缺少 `history-english.json`、`history-translations.json`、`q1-en.json` 或 `q4-en.json` 只警告，对应内容只显示原文。

同一个 Dockerfile 构建的镜像都要带快照，包括只供 AP 名册任务使用的镜像。构建命令漏写 `--ignore-file=.dockerignore` 时，快照会被 `.gitignore` 排除，构建同样会失败。

tag 要同时包含版本、PR 范围和提交 SHA，便于追溯：

只替换 PR_ID，再执行后续命令。`VERSION_ID` 建议使用不含点号的短版本，例如 `v082`；`PR_ID` 写本次包含的 PR 范围，例如 `pr19-pr20`。

```bash
VERSION_ID=v$(node -p "require('./package.json').version.replaceAll('.','')")
PR_ID="prN"
MERGE_COMMIT_SHA=$(git rev-parse --short=8 HEAD)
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

从本次成功构建的 results.images 中选择与 IMAGE_TAG 完全匹配的产物，将其 sha256:… 完整摘要赋给 DIGEST。确认候选 revision 的 status.imageDigest 与之相同。

```bash
gcloud run deploy okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --image=us-west1-docker.pkg.dev/knowledge-base-496322/unitx-internal/okr-transparency-app@${DIGEST:?missing digest} \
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

完成上述验收清单，确认线上仍是原回切目标、账号有效且候选摘要匹配。若主线或流量发生变化，停止并重新核对。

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

必须检查流量归属：

```bash
gcloud run services describe okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --format='value(status.traffic)'
```

## 7. 回滚

保留上一版本 revision。登录失败、权限越界、数据错乱或关键路径异常时停止发布和受影响写入。确认旧程序兼容现有数据后切回已验证的 revision，复查流量与只读验收。若不兼容，先隔离写入并启动经批准的数据恢复流程。

```bash
gcloud run services update-traffic okr-transparency-app \
  --project=knowledge-base-496322 \
  --region=us-west1 \
  --to-revisions=<PREVIOUS_REVISION>=100
```

`<PREVIOUS_REVISION>` 按 [生产台账](RELEASES.md) 取，不要凭版本号猜，更早的版本可能读不了现在的数据。先看正在服务的是哪个修订（`gcloud run services describe okr-transparency-app --region=us-west1 --project=knowledge-base-496322 --format='value(status.traffic)'`）：

- 台账最近一条「已上线」写的就是它：用那条记录写明的回切修订。
- 台账里还没有它（刚发版，记录还没写）：用最近一条「已上线」记录里上线的那个修订，否则会多退一版。

查到的版本是 v0.17.0 或更早时，先按下面的「季度压缩后的回切下限」查一次日志，确认能切再切。

**备份的人怎么演练**　把命令里的修订换成当前正在服务的那个再执行一次。流量不会变化，但能证明这个人有权限、会操作。

从 v0.14.0 切回 v0.13.1 时，进展、分数和草稿都能正常读取。如果新版已经合并过团队，切回期间不要调整组织或新建季度，旧版会把已移走的成员放回合并后的团队。切回后请用户刷新已打开的页面。

**季度压缩后的回切下限**　季度原文超过 900 KB 时会压缩保存。从那以后，不要切回 v0.17.0 或更早的版本，能读压缩季度的第一个版本是 v0.18.0。旧版的整个季度工作台都打不开，不只是这个季度。数据不会丢，换回新版即恢复。

回切到更早的版本前，先打开一次季度工作台，再执行下面的查询。只要有季度是压缩保存的，每台服务器每天都会记一条 `event="quarter.packed"`。有结果就不能切回 v0.17.0 或更早的版本，没有结果才可以。

```bash
gcloud logging read 'resource.labels.service_name="okr-transparency-app" AND jsonPayload.event="quarter.packed"' \
  --project=knowledge-base-496322 --freshness=30d --limit=5 --format='value(timestamp,jsonPayload.details.period)'
```

**草稿单独存放后的回切**　从带有 `local/draft-storage.mjs` 的版本切回没有它的版本（v0.19.0 及以前），已发布的目标和进展不受影响，但草稿会退回到升级时的样子。切回 v0.17.0 或更早还要先查上一条：

- 升级后写的草稿，旧版看不到，仍开着的页面刷新数据后也看不到。内容还在 `quarterDrafts`，换回新版后恢复。
- 升级前就有的草稿，旧版显示升级时的内容。升级后已发布的不会再出现，已放弃的会重新出现，再放弃一次即可。
- 换回新版后，回切期间在旧版改过的草稿以旧版那份为准，其余仍是回切前的内容。

所以回切前先通知大家把正在写的内容发布，或复制一份留底。发版和回切时流量一次切完，不要按比例分流：两个版本同时保存同一份草稿时，会反复提示冲突。

## 告警

规则在 [deploy/monitoring](../deploy/monitoring)，一条一个文件，2026-12-24 建在 `knowledge-base-496322`，发到项目负责人的邮件渠道。

| 文件 | 什么时候发邮件 | 先做什么 |
| --- | --- | --- |
| `failure.json` | 请求出错、超过 20 秒，或启动失败。30 分钟内最多一封 | 打开网站确认能否使用，再看同一时间的日志。刚发过版就回滚 |
| `quarter-size.json` | 季度数据接近单份文档 1 MB 的上限 | 查 `event="quarter.size"` 是哪个季度，尽快处理。到上限后所有人都不能发布和填报 |
| `refused.json` | 30 分钟内超过 5 次保存被拒，月报里被拒的也算。两人同时修改引起的自动重试不算 | 查 `event="workspace.refused"` 的原因，再问是谁遇到了问题 |
| `roster-job.json` | 名册任务超过 30 小时没有成功 | 查看 `okr-ap-roster` 最近一次执行 |

告警看不到这些情况，要靠人发现：个别人登录不了（请求到不了服务），以及只有一两次的保存失败。填写初期每天看一次「团队发布情况」，并在通知里写明遇到问题找谁。

`refused.json` 数的是日志指标 `okr_refused`，定义在 `refused-metric.json`，要先用 `gcloud logging metrics create okr_refused --config-from-file=deploy/monitoring/refused-metric.json` 建好。

新建规则，渠道编号用 `gcloud beta monitoring channels list` 查：

```bash
gcloud monitoring policies create --project=knowledge-base-496322 \
  --policy-from-file=deploy/monitoring/failure.json --notification-channels=<CHANNEL>
```

改规则先改文件，再用 `gcloud monitoring policies update <POLICY> --policy-from-file=<文件> --set-notification-channels=<CHANNEL>` 更新，不要在控制台里手工改。漏写渠道的话，规则还在但不再发邮件。

改完 `failure.json` 演练一次，写一条假日志，几分钟内应收到「OKR：服务出错」的邮件：

```bash
gcloud logging write okr-alert-drill 'OKR alert drill, not a real failure' --severity=ERROR \
  --project=knowledge-base-496322 --monitored-resource-type=cloud_run_revision \
  --monitored-resource-labels=project_id=knowledge-base-496322,service_name=okr-transparency-app,revision_name=alert-drill,configuration_name=okr-transparency-app,location=us-west1
```

## 发布记录模板

每次尝试结束后立即在独立文档 PR 追加到 [生产台账](RELEASES.md)，合并并回读后才算完成。保留原记录，回切另记。公开仓库只写脱敏摘要和可公开的责任人标识，详细证据留在受控环境中。

```markdown
### 北京时间 · vX.Y.Z · 已上线 / 失败 / 被后续版本包含 / 已回切
- 负责人、变更原因、全部 PR、包含版本与用户影响：
- 上一生产版本、回切修订、旧版数据兼容性：
- 主线 SHA、远端标签、主线 CI 链接、Build ID、镜像 SHA-256：
- 风险等级、数据影响、恢复点和演练结论（不适用写明原因）：
- 候选修订、逐项验收与证据编号：
- 实际服务修订、切流时间与比例、生产验收、异常及处置：
```
