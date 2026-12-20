# OKR 更新与发布

修改 OKR 应用前阅读 [更新和发布流程](okr-transparency-app/docs/RELEASE_CLOUD_RUN.md)。从最新 main 建分支，通过 PR 和 verify 合并。产品变更在 CHANGELOG 的 Unreleased 下新增条目，或同步升级版本和锁文件并填写版本说明。

生产发布需明确授权。先合入主线，再核对远端标签、主线 CI、上次实际切流记录及数据恢复条件。按手册完成候选、切流、验收与[台账](okr-transparency-app/docs/RELEASES.md)追加。失败、回切也要记录。缺少证据时停止对应步骤，禁止将生产快照、账号、密钥和原始日志提交到公开仓库。
