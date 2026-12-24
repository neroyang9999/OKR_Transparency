# OKR Transparency — 协作约定

## 仓库结构

```
OKR专项/                      ← git 仓库根（不是 app 根）
├── okr-transparency-app/     ← Next.js 应用，几乎所有代码在这里
├── .worktrees/               ← 所有开发用的 worktree（未纳入版本控制）
└── CLAUDE.md
```

注意 git 仓库根比应用根高一层。`git status` 输出的路径都带 `okr-transparency-app/` 前缀，而在应用目录内执行的 pathspec 是相对当前目录的 —— 两者混用会得到空结果。

## 工作流铁律

**开发一律在 worktree 里进行，`main` 是只读镜像。**

`main` 工作树的唯一职责是回答"线上到底是什么样"。它只接受 `git pull --ff-only`，**永不编辑**。哪怕只改一行文案也开 worktree —— 一条规则比两条可靠。

### 开新任务

从**最新的 origin/main** 切，不要从本地 HEAD 切：

```bash
git fetch origin
git worktree add .worktrees/<任务名> -b <前缀>/<任务名> origin/main
```

分支前缀按发起方：`codex/`、`claude/`、`agent/`。

### 2027 Q1 填写期的发版限制（2027-01-04 至 02-10）

大家从 1 月起在线上填写，规则和界面不要在他们填到一半时变。1 月 4 日前要上线的改动照常走流程。

- **只合并修复和文档。** 功能 PR 可以继续开发，但保持未合并。发版只能基于最新 main，合并了就会跟着下一次紧急修复一起上线。唯一例外是季度压缩（`claude/quarter-compression`），计划 1 月 11 日至 22 日上线。
- **只发挡住人填写的修复**，时间放在周一至周四北京时间 21:00–22:00。1 月 25 日至 2 月 10 日是月报填报期，只修保存或登录故障。

2 月 10 日之后删掉这一节。

### 任务结束

PR 合并后**立刻**回收，不要留到下次：

```bash
git worktree remove --force .worktrees/<任务名>
git branch -d <前缀>/<任务名>
```

每个 worktree 有自己的 `node_modules` + `.next`，约 0.9–1.7 GB。10 个不清理就是 13 GB。

## 常用命令

在 `okr-transparency-app/` 下执行：

```bash
npm install
npm test          # vitest run --environment node src
npm run lint
npm run build
npm run dev
```

要在真实应用里验证某个行为，用种子脚本一条命令造场景，别手写 fixture：

```bash
npm run seed:local                                  # QA Team / yating li，一个已对齐 + 一个未对齐
node scripts/seed-local.mjs --team "AP OPS" --as zhicheng@unitxlabs.com
node scripts/seed-local.mjs --no-member-aligned     # 成员 Objective 全部未对齐
npm run seed:local:restore                          # 还原（务必执行）
```

它会写 `.env.local`（`OKR_DEV_BYPASS_AUTH` + file 存储）并打印该打开的 URL。身份从 `data/okr-admin-config.json` 反查，不用手填负责人和显示名。

技术栈：Next.js 16 / React 19 / TypeScript / Tailwind 3 / vitest。

## 哪个季度归哪套系统

**`okr-transparency-app/local/`（代码里写作 `@lab`）是线上代码**，不是本地样例。它就是 2027 Q1 起的季度工作台。

| 系统 | 代码 | 负责的季度 |
|---|---|---|
| 季度工作台 | `local/` | 2027 Q1 起的全部内容：总表、团队、个人、月报、组织 |
| 工程月报 | `src/lib/engineering`、`src/app/engineering` | 2026 Q4 及以前的总表，只开放 2026 年 12 月填报 |
| 团队 OKR | `src/lib/okr`、`src/components/okr-*` | 2026 Q4 及以前的团队和个人 OKR |

- **新功能只加在季度工作台。** 另外两套只修错。
- **不要直接改 `src/app/engineering/model.ts` 的 `period` 和 `activePeriod`。** 它们不是「当前季度」，往后改一个季度，2026 Q4 的 10–12 月分数会从页面消失。要等 Q4 锁定、合成只读归档后再删。季度阶段一律读存储值。
- 数据存在哪个集合、谁写、脚本能不能删，见 `okr-transparency-app/DATA_STRUCTURE.md` 第 13 节。新增集合要同时改那张表和 `scripts/firestore-collections.mjs`，否则数据脚本会停下。

## 已经踩过的坑

以下都是真实发生过的，别重复：

- **本地 main 落后 23 个提交没人发现。** 所有开发都在 worktree 里，主工作树从来没 pull 过，磁盘上是几个版本前的代码。在 `main` 目录下读代码前先 `git fetch && git status` 确认它是最新的，否则你会基于早已删除的文件推理。
- **在 main 里改了 828 行然后弃置。** 那些改动在 git 历史中完全不存在，还与后续上游改动冲突，堵住了 fast-forward。要么当场开 PR，要么当场丢弃。
- **同一件事出现两个分支副本**（`codex/action-center-draft` 与 `agent/action-center-workflow`）。开工前先 `git branch -a | grep <关键词>` 查有没有人在做。
- **删 worktree 前必须确认没有未合并工作。** 检查 `git -C <worktree> status --porcelain` 和 `git -C <worktree> rev-list --count origin/main..HEAD`，两者都为空/0 才能删。
- **手写本地 fixture 三次踩空。** `readDraft` 读 `data/okr-period-snapshots.json` 的优先级高于 `data/okr-snapshot.json`，只写后者会得到"0 个 Objective"；成员级记录必须同时带 `owner_email`（`filterDraftByOwner` 按邮箱判 scope）和与配置一致的 `owner` 显示名（按 ownerAliases 判归属），错一个就被静默过滤。用 `npm run seed:local`，别手写。
- **`data/okr-drafts.json` 和 `data/okr-period-snapshots.json` 列在 `.gitignore` 里却仍被跟踪**（先提交后加规则，gitignore 对已跟踪文件无效）。本地跑应用照样会把它们改脏，提交前务必 `git status -- data`。CI 有一步专门拦这个。
- **修"某功能拿不到数据"类 bug 时，先查谁消费这个返回值。** 数据一旦出现，所有依赖它的休眠代码会同时激活。真实案例：修好成员对齐候选后，一段一直是死代码的 `withDefaultAlignment` 被唤醒，开始自动预选对齐目标，导致又发一版。改前先 `grep` 消费点，并把它们列进验证清单。
- **验证时"没要求却发生的行为"是疑点，不是成功信号。** 上面那次自动预选，第一轮本地验证就看到了，却被当成"修复生效"的证据。
- **线上 Cloud Run 的流量钉死在具体 revision，改配置必须补一步 `update-traffic`。** `gcloud run services update --min-instances=1` 只会新建一个拿不到流量的 revision，生产继续跑旧配置 —— 而 gcloud 会打印 `revision <旧名字> has been deployed and is serving 100 percent of traffic`，看起来完全成功（那个名字是当前 serving 的旧 revision，不是它刚建的）。service 模板里的 `minScale: '1'` 也确实写上了，看配置 diff 同样像成功。**验证要查实际 serving 的那个 revision，不要查 service 模板。** 详见 `okr-transparency-app/docs/RELEASE_CLOUD_RUN.md` 的"改扩缩容参数"一节。
- **`instance_count` 指标不上报 min-instance 常驻的实例。** 上面那次是靠"指标 24 分钟没数据"发现没生效的 —— 但改对之后该指标的 active/idle 依然全是 0，差点被反向误判成失败。验证常驻实例要看 `billable_instance_time`（持续 `1.00` = 1 个实例在计费）和 revision 状态里的 `MinInstancesProvisioned`。**一个指标能证伪不代表它能证实。**

## 其他

- `okr-transparency-app/data/*.json` 是 `OKR_STORAGE=file` 模式下的数据存储。它们**已纳入版本控制**，本地跑应用会把它们改脏 —— 提交前确认这是你想要的改动，而不是随手跑出来的运行状态。
- 根目录 `.gitignore` 有 `/*.md` 规则（忽略根级 markdown 草稿）。本文件靠 `!CLAUDE.md` 例外才被跟踪，新增根级文档同样需要加例外。
- PR 会跑 CI（`.github/workflows/ci.yml`：`npm ci` / `test` / `lint` / `build`，外加一步检查 `data/` 下被跟踪文件未被改动）。本地不必再串行跑一遍全套，push 后看 PR 检查即可。
