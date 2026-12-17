# AP 研发人员同步

Portal 的正常 Moka 批次提交后，向专用私有桶发布 `ap-rd/latest.json`。解决方案组和 NA 均不属于同步范围。OKR 每天上海时间 05:30 读取当日批次。首次发布使用预览模式，至少运行 7 天。到期仍保持预览，只有在核对结果、确认切换后才会新增普通成员。

## 检查和复核

在 OKR 管理后台打开「组织与权限 → AP 研发人员同步」。核对时间、人数、预计新增及待复核清单。仅管理员可见。现有账号不自动改组或停用。调岗由管理员在成员页确认。明确离职先安排负责人交接，再停用，保留账号和历史 OKR。名册缺席要先查明原因。未映射的研发直属、实习、劳务、同名、换邮箱及已停用账号均不能直接新增。

最近批次的摘要和身份对照单独保存在 Firestore `okrAdmin/apRoster`，不进入团队和成员的公开接口。预览模式每次都会按最新 OKR 配置重新计算。调整账号后可重用当日名册，无需重新触发 Portal 同步。页面上的名册时间仍为源数据的获取时间。结果不变时跳过写入，正式模式仍跳过已处理的批次。

手动预览前确认任务的 `OKR_ROSTER_APPLY=false` 且已有当天的有效名册，再执行下列命令。切勿在日志或仓库附上人员名单。

```powershell
gcloud run jobs execute okr-ap-roster --region=us-west1 --project=knowledge-base-496322 --wait
gcloud scheduler jobs describe okr-ap-roster --location=us-west1 --project=knowledge-base-496322
```

若摘要时间过旧，检查 Portal 的组织同步记录及运维页，确认人员同步未被拦截、导出对象已更新，再检查 Cloud Run Job 的执行状态。缺少当日数据、批次倒退、较上轮减少超过一成、重复身份或范围错误会中止处理。配置冲突时重新读取数据，不能覆盖其他管理员的修改。

## 发布与停用

使用 `deploy/scripts/provisioning/ap_roster.ps1`，按 Storage、Job、Schedule 分阶段创建。Storage 使用独立私有桶，限定两端服务账号只访问指定对象。Portal 设置 `OKR_ROSTER_BUCKET`，原有 Moka 凭据仅在 Portal 保留。Job 传同一桶名、OKR 服务账号和此次镜像，先手工验证预览再建立调度。调度身份只触发任务，不拥有 OKR 管理员权限。

出现异常时暂停 Scheduler 的 `okr-ap-roster`，确保 Job 的 `OKR_ROSTER_APPLY=false`。暂停调度不改变现有账号。若需要暂停 Portal 导出，可移除其 `OKR_ROSTER_BUCKET` 配置并按发布流程更新实际服务版本。
