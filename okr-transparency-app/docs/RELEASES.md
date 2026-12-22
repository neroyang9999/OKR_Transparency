# 生产发布台账

截至 2026-12-22，时间均为北京时间。新发布按[发布流程](RELEASE_CLOUD_RUN.md)在下方追加，保留失败、回切和配置事件。产品变化见 [CHANGELOG](../CHANGELOG.md)。

## 后续发布记录

<!-- 每次追加一节，复制发布手册的记录模板 -->

### 2026-12-22 11:00 · v0.12.1 · 已上线

- neroyang9999 负责发布。包含 [#62](https://github.com/neroyang9999/OKR_Transparency/pull/62) 上版台账、[#63](https://github.com/neroyang9999/OKR_Transparency/pull/63) 跨团队对齐（v0.11.4 未单独上线）、[#64](https://github.com/neroyang9999/OKR_Transparency/pull/64) 季度组织、拆分与 KR 交接、[#65](https://github.com/neroyang9999/OKR_Transparency/pull/65) 版本说明、[#66](https://github.com/neroyang9999/OKR_Transparency/pull/66) v0.12.0 构建失败记录和 [#67](https://github.com/neroyang9999/OKR_Transparency/pull/67) 独立编译修复与 CI。2026 Q4 起各团队直属 Engineering，历史季度保留原组织。
- 上一版 v0.11.3，保留回切修订 `okr-transparency-app-v0113-pr57-pr60-f92ab972`。旧版读写已在隔离库验证。若发生组织或交接写入，回切前须暂停相关写入并复核兼容性，切流无法撤销数据变化。
- 主线 `decd2307c4e3dfa1e04a725a6bf1b327035b1561`，远端标签 `v0.12.1`，[主线 CI](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50957032576) 通过。构建 `5a7cfa7a-2a34-4eaa-9db2-d4a173e737cf`，镜像 `sha256:c7d68c35f0290a6468291211bc2d466a5b2eb0556a9f7f6ff4a3bdca45d885b2`。
- L3。使用此次联合发布前的全库导出，隔离还原后逐文档核对 ID 和字段一致，旧镜像读写回读通过。生产未执行迁移或恢复，基线、候选、切流前后文档数、内容和更新时间指纹一致，工程快照与上版一致。受控证据 v0120-recovery。
- 候选 `okr-transparency-app-v0121-pr63-pr64-decd2307` 在 0% 流量下核对镜像、配置、IAP 和启动版本。隔离环境 531 项测试及四组浏览器回归通过，覆盖权限、季度、草稿、进度、跨团队对齐、历史保护、拆分与交接。候选与正式域名均用登录态和日志核对 13 个页面及日历、管理和 Q4 组织接口。页头在隔离浏览器核验，未直接读取线上页头。受控证据 v0121-smoke。
- 11:00:44 确认同一修订承接 100% 生产流量。候选对齐图首次请求 5.46 秒，复测 0.60 秒。正式域名验收页面与关键接口均返回 200，未发现服务错误，未回切。

### 2026-12-22 10:36 · v0.12.0 · 失败（构建阶段）

- neroyang9999 负责发布。包含 [#62](https://github.com/neroyang9999/OKR_Transparency/pull/62) 上版台账、[#63](https://github.com/neroyang9999/OKR_Transparency/pull/63) 跨团队对齐（v0.11.4）、[#64](https://github.com/neroyang9999/OKR_Transparency/pull/64) 季度组织与交接、[#65](https://github.com/neroyang9999/OKR_Transparency/pull/65) 版本说明。v0.11.4 未单独上线。
- 主线 `be9df1baa3a89ba58a0588242a4b4c45d6c88496`，保留远端标签 `v0.12.0`，[主线 CI](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50954483077) 通过。构建 `cbe93a54-a293-4480-a5b3-b00961fd5ac3` 在独立编译 ap-roster 时引入网页依赖并失败，无发布镜像摘要、无候选、未切流。
- L3。全库导出和隔离还原成功，文档逐字段比对一致，原镜像在隔离库读写回读通过。原版本可读现有数据，后续发生组织变更需在回切前重新核对。受控证据 v0120-recovery。隔离测试 531 项通过，候选与正式验收未执行。
- 正式服务仍为 v0.11.3，`okr-transparency-app-v0113-pr57-pr60-f92ab972` 承接 100% 流量，未修改生产记录，无需回切。修复需新 PR 和新标签。

### 2026-12-21 22:49 · v0.11.3 · 已上线

- neroyang9999 负责发布。包含 [#59](https://github.com/neroyang9999/OKR_Transparency/pull/59) 的上版台账、[#57](https://github.com/neroyang9999/OKR_Transparency/pull/57) 的行动中心归档只读、[#60](https://github.com/neroyang9999/OKR_Transparency/pull/60) 的四页季度统一及 [#61](https://github.com/neroyang9999/OKR_Transparency/pull/61) 的版本说明。团队无数据时显示空状态，首次保存时才创建草稿。
- 上一版 v0.11.2，回切修订 `okr-transparency-app-v0112-pr58-4a17ea79`。存储结构兼容，旧版可能无法显示新增季度的团队记录。回切前须核对新增写入，回切不撤销数据。
- 主线 `f92ab972ee9a5f2a51f53c461631924809036179`，远端标签 `v0.11.3`，[主线 CI](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50824084299) 通过。构建 `a8b82d75-d219-4e21-b9cb-9c12abf4edc5`，镜像 `sha256:78e3a2b8fa3d5f451a132d0d35fb98d2e06148c3fc3d54b9f125169619f49101`。
- L2。发布前完成并核验 Firestore 全库导出，PITR 未开启，无迁移、批量写入或恢复操作，无需恢复演练。8 个业务集合在基线、候选、切流前后文档计数和版本指纹一致。私有快照与上版相同。
- 候选 `okr-transparency-app-v0113-pr57-pr60-f92ab972`，0% 流量时核对镜像、IAP、运行配置和只读基线。隔离环境 498 项测试通过，浏览器验证版本、四页跳转、草稿、空状态、历史只读及中英文页面。候选与正式域名均通过已登录 Chrome 和请求日志核验 12 个页面及管理、季度接口，未直接读取线上页头。受控证据编号 v0113-smoke。
- 22:49 切入上述修订并确认 100% 流量，正式镜像摘要匹配。验收期间新修订未发现 HTTP 4xx、5xx 或错误日志，无回切。

### 2026-12-21 16:55 · v0.11.2 · 已上线

- neroyang9999 负责发布。包含 [#56](https://github.com/neroyang9999/OKR_Transparency/pull/56) 的上版台账和 [#58](https://github.com/neroyang9999/OKR_Transparency/pull/58) 的历史总表更新。四个归档季度完整展示验收标准，列表保留摘要，详情分别展示实绩、完整偏差说明及原文。
- 上一版 v0.11.1，回切修订 `okr-transparency-app-v0111-pr55-7a321e3b`。旧版可直接读取原有数据，回切后历史页恢复原来的摘要和折行限制。
- 主线 `4a17ea7962739938f77a1a15e77eae57499442e2`，远端标签 `v0.11.2`，[主线 CI](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50762812383) 通过。构建 `f83da52f-2158-46be-af3d-cd8bc389d1ec`，镜像 `sha256:4de1a5ab708245f00bc04825849a08de33246bdeba726b7e5500a5e15d6dd39d`。
- L2。仅更新只读展示和随镜像打包的译文与摘要。对照上版构建包，原始评分、缺失记录和待核状态逐项一致。无数据库迁移或写入。已核对上次全库导出成功且仍可读取，PITR 未启用，本次无需恢复演练。
- 候选 `okr-transparency-app-v0112-pr58-4a17ea79`。使用与实际上传文件匹配的历史快照，在隔离环境完成各季度、双语详情和三种屏宽的内容回归。零流量候选和正式域名均通过已登录浏览器访问，按 Cloud Run 日志核对归档详情、当季月报、对齐视图、团队和我的行动的响应及修订。受控证据编号为 v0112-smoke。
- 16:55 切入上述修订，核对镜像摘要与流量 100%。生产只读基线未变，验收期间未发现该修订的 HTTP 4xx、5xx 或错误日志。无回切。

### 2026-12-21 15:00 · v0.11.1 · 已上线

- neroyang9999 负责发布。包含 [#54](https://github.com/neroyang9999/OKR_Transparency/pull/54) 的上版台账和 [#55](https://github.com/neroyang9999/OKR_Transparency/pull/55) 的工程总表修复。首页打开最新可见计划，Q4 显示完整双语验收标准，移除原始文档和账号菜单月报入口，已核准的负责人可更新本人 12 月进展。
- 上一版 v0.11.0，回切修订 `okr-transparency-app-v0110-pr53-ff90d4aa`。原有数据结构兼容，回切保留新增填报，但旧版会再次误判填报权限。
- 主线 `7a321e3bd291463aa0e60cec4e1465d5878531b4`，远端标签 `v0.11.1`，[主线 CI](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50745965711) 通过。构建 `7505eaf9-aa03-45bc-a40b-dffaac41b981`，镜像 `sha256:766b805c7a02bf1f8b417e1482404ffe19e616c849e64e73d66dfac723d2b70a`。
- L2。保留已验证的 IAP 身份，沿用原授权清单和快照。无数据迁移、批量写入或权限配置变更。已核对上版全库导出成功且仍可读取，未开启 PITR，本次无需恢复演练。
- 候选 `okr-transparency-app-v0111-pr55-7a321e3b`。隔离验证覆盖授权范围、越权拒绝、锁定与移交。候选零流量和正式域名均通过身份、版本、默认计划、双语总表、月报入口、团队、我的行动和对齐视图只读验收。受控证据编号为 v0111-smoke。
- 15:00 切入上述修订并确认流量 100%。配置和历史数据基线一致，未在生产提交填报。验收期间未发现该修订的 HTTP 4xx、5xx 或错误日志。无回切。

### 2026-12-20 23:05 · v0.11.0 · 已上线

- neroyang9999 负责发布。[#52](https://github.com/neroyang9999/OKR_Transparency/pull/52) 补齐流程和台账，[#53](https://github.com/neroyang9999/OKR_Transparency/pull/53) 统一季度管理、目标承接、月度进展和按责任范围补报。沿用现有页面布局。
- 上一版 v0.10.1，回切修订 `okr-transparency-app-v0101-pr51-45f850c`。旧版可读写原有记录，回切后新工作区暂不可见，数据库写入会保留。
- 主线 `ff90d4aaceef8fe9511366196c36727fe38d8cd5`，远端标签 `v0.11.0`，[主线 CI](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50639814552) 通过。构建 `f845863d-d7af-4d20-8c90-43d447e6f267`，镜像 `sha256:13008083b21cd7bc509e4ad2f879d6c1c41ba63476d6ca8f4dd503e3f6c9f22b`。
- L3。权限配置按审批更新，变更前后均完成全库导出。变更前备份已隔离恢复并逐字段核对，旧版读写演练通过。未批量改写历史 OKR。受控证据编号为 v0110-recovery。
- 候选 `okr-transparency-app-v0110-pr53-ff90d4aa`。隔离验证覆盖管理员、TL、成员、跨季度草稿、共享 KR、个人对齐、交接与冲突。零流量验收通过 IAP 正式管理员、季度目录、历史地图和工程月报。受控证据编号为 v0110-smoke。
- 2026-12-20 23:05 切入上述修订，实际流量 100%。正式域名复核身份、版本、季度与历史数据通过。无回切。

## 历史全量流量事件

按 Cloud Run 管理日志 response.status.traffic 中 100% 的修订顺序去重。时间是首次观察到该状态的时间。前一项为当时回切目标。修订省略 okr-transparency-app- 前缀。PR 取相邻代码线索间的 Git 第一父链，回切后再次切入会重复列出。未知项标为 —。人工验收、发布人、数据变更和回切原因未统一留档，不追认通过。

| 时间 | 事件 | 修订标称版本 | 修订 | 前一修订 | 包含 PR |
|---|---|---|---|---|---|
| 2026-07-02 15:00:05 | 切入 | — | 00001-9b4 | — | — |
| 2026-07-02 15:08:10 | 切入 | — | 00003-2qp | 00001-9b4 | — |
| 2026-07-02 15:09:08 | 切入 | — | 00004-lkw | 00003-2qp | — |
| 2026-07-07 15:14:24 | 切入 | — | 00005-6vc | 00004-lkw | — |
| 2026-07-15 12:19:15 | 切入 | v0.7.0 | v070-25a9a19 | 00005-6vc | — |
| 2026-07-15 16:17:55 | 切入 | v0.7.1 | v071-2707f7b | v070-25a9a19 | — |
| 2026-08-10 16:24:27 | 切入 | v0.7.2 | v072-0d269e2 | v071-2707f7b | — |
| 2026-08-10 22:58:18 | 切入 | v0.7.3 | v073-ad17c11 | v072-0d269e2 | #1 #2 #3 |
| 2026-08-11 14:38:54 | 切入 | v0.7.4 | v074-d97d945 | v073-ad17c11 | — |
| 2026-08-11 14:59:31 | 切入 | v0.7.5 | v075-94df92a | v074-d97d945 | — |
| 2026-08-11 17:37:21 | 切入 | v0.7.7 | v077-4f143ef | v075-94df92a | #4 |
| 2026-08-11 23:21:45 | 切入 | v0.7.8 | v078-a9834d6 | v077-4f143ef | #5 |
| 2026-08-12 01:13:37 | 切入 | v0.7.9 | v079-db6974a | v078-a9834d6 | #6 #7 #8 |
| 2026-08-12 16:38:10 | 切入 | v0.7.9 | v079-0a3174c | v079-db6974a | #9 |
| 2026-08-12 21:59:24 | 切入 | v0.7.10 | v0710-3915940 | v079-0a3174c | #10 #11 #12 |
| 2026-08-13 14:38:12 | 切入 | v0.7.10 | v0710-aed2db3 | v0710-3915940 | #13 |
| 2026-08-13 16:31:16 | 切入 | v0.7.11 | v0711-9f8046c | v0710-aed2db3 | #14 |
| 2026-08-13 20:24:11 | 切入 | v0.7.11 | v0711-pr15-909a9ada | v0711-9f8046c | #15 |
| 2026-08-13 22:01:40 | 切入 | v0.8.0 | v080-pr16-pr17 | v0711-pr15-909a9ada | #16 #17 |
| 2026-08-14 14:39:14 | 切入 | v0.8.1 | v081-pr18-02850ae | v080-pr16-pr17 | #18 |
| 2026-08-17 13:50:22 | 切入 | v0.8.2 | v082-pr20-7eca76f | v081-pr18-02850ae | #19 #20 |
| 2026-08-21 17:15:00 | 切入 | v0.8.3 | v083-pr21-aca63cd | v082-pr20-7eca76f | #21 |
| 2026-08-21 17:52:30 | 切入 | v0.8.4 | v084-pr22-06f2cba | v083-pr21-aca63cd | #22 |
| 2026-08-21 23:56:28 | 切入 | v0.8.5 | v085-pr25-pr28-693dcb8 | v084-pr22-06f2cba | #23 #24 #25 #26 #27 #28 |
| 2026-08-22 21:29:29 | 切入 | v0.8.6 | v086-pr29-pr30-17a6465 | v085-pr25-pr28-693dcb8 | #29 #30 |
| 2026-09-03 15:37:15 | 配置 | v0.8.6 | v086-pr29-pr30-min1 | v086-pr29-pr30-17a6465 | — |
| 2026-09-03 18:33:09 | 切入 | v0.8.7 | v087-pr36-pr37-0a5019c | v086-pr29-pr30-min1 | #31 #32 #33 #34 #35 #36 #37 #38 |
| 2026-09-03 18:35:18 | 回切 | v0.8.6 | v086-pr29-pr30-min1 | v087-pr36-pr37-0a5019c | — |
| 2026-09-03 18:39:25 | 重新切入 | v0.8.7 | v087-pr36-pr37-0a5019c | v086-pr29-pr30-min1 | #31 #32 #33 #34 #35 #36 #37 #38 |
| 2026-10-10 17:46:04 | 切入 | v0.8.8 | v088-pr40-pr42-557df16 | v087-pr36-pr37-0a5019c | #39 #40 #41 #42 |
| 2026-12-17 17:05:23 | 切入 | v0.8.9 | v089-pr43-4058c84 | v088-pr40-pr42-557df16 | #43 |
| 2026-12-17 17:43:58 | 切入 | v0.8.10 | v0810-pr44-12c9515 | v089-pr43-4058c84 | #44 |
| 2026-12-17 19:29:01 | 切入 | v0.8.11 | v0811-pr46-fb1a690 | v0810-pr44-12c9515 | #45 #46 |
| 2026-12-17 20:46:52 | 切入 | v0.9.0 | v090-pr47-715d56b | v0811-pr46-fb1a690 | #47 |
| 2026-12-17 21:16:16 | 切入 | v0.9.1 | v091-pr48-9463c00 | v090-pr47-715d56b | #48 |
| 2026-12-18 11:50:13 | 切入 | v0.9.2 | v092-pr49-fb59668 | v091-pr48-9463c00 | #49 |
| 2026-12-20 08:14:56 | 切入 | v0.10.1 | v0101-pr51-45f850c | v092-pr49-fb59668 | #50 #51 |

## 构建与代码对照

Cloud Build 成功产物与修订按完整 SHA-256 匹配，表内仅展示摘要前 12 位。代码列来自修订名，v080 采用 #17 合并点，min1 沿用同镜像的代码线索。包版本取该提交，无法证明当时构建目录无本地改动。CI 为对应主线提交的运行记录。早期未命名版本不按日期推断。v0.8.0 和 v0.8.1 对应代码线索的包版本均为 0.7.11，保留差异。v0.8.1 的 Git 标签另指向 b27be9f。

| 修订 | 代码线索 | 包版本 | CI | Build ID | SHA-256 前缀 |
|---|---|---|---|---|---|
| 00001-9b4 | — | — | — | — | 59f50d05f1c2 |
| 00002-27k | — | — | — | — | 59f50d05f1c2 |
| 00003-2qp | — | — | — | — | 59f50d05f1c2 |
| 00004-lkw | — | — | — | — | 59f50d05f1c2 |
| 00005-6vc | — | — | — | — | 59f50d05f1c2 |
| v070-25a9a19 | 25a9a197 | 0.7.0 | — | 4d2bba1e-4294-4cdd-8888-9568936fb5bc | 0890987a4e3b |
| iapfix-0629 | — | — | — | f937e8db-5e5b-4fca-9469-21c0408e956a | ac5dba6792d4 |
| v071-2707f7b | 2707f7be | 0.7.1 | — | e4028777-5716-41ad-bd21-4471e308e8be | 66e62240a47b |
| v072-0d269e2 | 0d269e25 | 0.7.2 | — | 57426d45-0410-40b2-a119-9b3aa217626d | 6b61bd261348 |
| v073-ad17c11 | ad17c11b | 0.7.3 | — | 885b1e0e-9105-4ebe-8603-94a1fa49a8f8 | 23985fb65ec5 |
| v074-d97d945 | d97d9451 | 0.7.4 | — | 254f1ba1-15de-4f41-baf2-5fc5416a90c0 | 1e7f45b77e63 |
| v075-94df92a | 94df92a0 | 0.7.5 | — | d7b3bf99-3d6c-4a6f-ab5c-6ab2ecf66e50 | ed1eedc864c5 |
| v077-4f143ef | 4f143eff | 0.7.7 | — | — | b0b55eb39938 |
| v078-a9834d6 | a9834d66 | 0.7.8 | — | f9129575-b028-49b3-94c5-9e5c3681ff23 | 7b38c78d3d13 |
| v079-db6974a | db6974a5 | 0.7.9 | — | a8e164b0-ea4a-4f42-b902-1baeb0104908 | 1fb56522ac5e |
| v079-0a3174c | 0a3174ca | 0.7.9 | — | 093059a5-1c69-4ea1-9e9b-8e95c4d8046a | d4ef1e9a9f22 |
| v0710-3915940 | 3915940a | 0.7.10 | — | — | 7b85cf29d378 |
| v0710-aed2db3 | aed2db39 | 0.7.10 | — | 66636771-0c8c-4263-8e84-3c02c0cfce0b | 0047eafde6a1 |
| v0711-9f8046c | 9f8046c8 | 0.7.11 | — | 528f3496-e5c6-4ac4-a2e5-1bcfaab77254 | 2555e355ba05 |
| v0711-pr15-909a9ada | 909a9ada | 0.7.11 | — | 05568389-1808-44ac-90a8-a1b10a2f2061 | c6130460b4b9 |
| v080-pr16-pr17 | d822d312 | 0.7.11 | — | 2ef73e2a-d467-4ea9-83d7-f4afc5e221a9 | f7e05aca48fd |
| v081-pr18-02850ae | 02850ae3 | 0.7.11 | — | 68080c46-104b-4fb8-b525-00a757710710 | fbd9275367e4 |
| v082-pr20-7eca76f | 7eca76fc | 0.8.2 | — | fe7a0aff-d426-466f-833c-26d19516a1ed | 40e6f62545cb |
| v083-pr21-aca63cd | aca63cdf | 0.8.3 | — | 79bc537d-6d65-45b1-bf70-9da6a67ef22d | 4cb1527a694d |
| v084-pr22-06f2cba | 06f2cba3 | 0.8.4 | — | a8423b47-3f35-4261-b137-434e846c754a | 0e2c45fb606d |
| standalone-test | — | — | — | 70f73d6d-11b5-4b71-b12d-92b216a3179b | f146ea09b7d5 |
| v085-pr25-pr28-693dcb8 | 693dcb82 | 0.8.5 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/32499347568) | 44dc4d47-4598-4d16-9e97-e392a9991dce | 1569f8924c28 |
| v086-pr29-pr30-17a6465 | 17a6465c | 0.8.6 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/32572252350) | 355c9289-f022-4237-aedb-0cde742225d6 | 61ad9c6c8c3e |
| v086-pr29-pr30-min1 | 17a6465c | 0.8.6 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/32572252350) | 355c9289-f022-4237-aedb-0cde742225d6 | 61ad9c6c8c3e |
| v087-pr36-pr37-0a5019c | 0a5019c4 | 0.8.7 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/33736226248) | d56c6aa1-36a4-4e79-a5a7-105648367886 | 2f96ac0ec8f3 |
| v088-pr40-pr42-557df16 | 557df16e | 0.8.8 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/38042034420) | b8c03d34-db74-4a1a-b9bc-c30ac30d51aa | bce3b6b5bc81 |
| v089-pr43-4058c84 | 4058c842 | 0.8.9 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50014844415) | 53bda4b3-a2a3-4c73-af8a-f974b048a246 | a0efbf34e4f9 |
| v0810-pr44-12c9515 | 12c9515c | 0.8.10 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50021901691) | 0a827ed7-9be1-40f0-b021-13cff6614037 | 29977099a462 |
| v0811-pr46-fb1a690 | fb1a690f | 0.8.11 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50032723470) | 9a06da40-8d19-4b7c-b5e3-8ea68dbdefc0 | 83392aa336ad |
| v090-pr47-715d56b | 715d56b5 | 0.9.0 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50053953085) | caab2fed-61b9-4dab-a4c3-bb1996a49635 | 5aa95b035597 |
| v091-pr48-9463c00 | 9463c007 | 0.9.1 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50059588360) | b7849460-9800-484a-b352-cbeb35d35c29 | a7cc24ec88c4 |
| v092-pr49-fb59668 | fb596688 | 0.9.2 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50218944527) | d43cec7f-3eba-4a7d-80be-93304f50bdea | 9b5b1f695c7f |
| v0101-pr51-45f850c | 45f850c8 | 0.10.1 | [success](https://github.com/neroyang9999/OKR_Transparency/actions/runs/50512239256) | e8db5588-a582-40a9-8105-f96b4033d880 | 7c9e1a2ad95b |

## 无独立全量切流证据的修订及未匹配修订的构建

仅记录创建时间，不能据此判断从未接收测试流量。v0.10.0 的 #50 随 v0.10.1 的 #51 正式上线。CHANGELOG 中 v0.2.0 至 v0.6.2、v0.7.6 未能单独对应全量切流。v0.7.3、v0.7.8、v0.8.0 有修订记录但缺独立日志标题。

| 创建时间 | 修订或镜像标签 | 状态与构建 |
|---|---|---|
| 2026-07-02 15:04:16 | 00002-27k | 已建修订，未查到全量切流 |
| 2026-07-15 14:33:54 | iapfix-0629 | 已建修订，未查到全量切流 |
| 2026-08-21 21:07:33 | standalone-test | 已建修订，未查到全量切流 |
| 2026-08-13 18:34:30 | v0711-pr15-004dfc | CANCELLED · 77c3092c-731a-4ec8-93a3-8897da835463 |
| 2026-08-21 20:37:12 | cachetest-1 | SUCCESS · 30d9e23b-6144-4614-b8cf-e60d862b87be |
| 2026-08-21 20:43:07 | cachetest-2 | SUCCESS · 62935a72-8aca-400b-95fa-938693d590d5 |
| 2026-12-17 18:16:19 | ap-roster-pr45-6b6f6cd | SUCCESS · c7ed404c-6744-4745-89e1-08e7aab2f165 |
| 2026-12-20 00:28:36 | v0100-pr50-9a95a4f | SUCCESS · eb59f335-6829-4bab-b028-0f3c3d30bbb6 |
