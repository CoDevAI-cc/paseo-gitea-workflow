<img src="../assets/logo.svg" width="64" height="64" alt="Gitea Workflow logo">

# Gitea Workflow 使用指南

Gitea Workflow（`@paseo-plugin/gitea-workflow`）的完整配置与操作说明。安装方式与宿主机能力边界请参阅 [README.zh-CN.md](../README.zh-CN.md)。

## 1. 全局与单项目配置

在 Paseo 中打开 **设置 → 插件 → Gitea Workflow**。

### 全局自动化与策略

| 配置项                     | 默认值      | 说明                                                                                                                     |
| :------------------------- | :---------- | :----------------------------------------------------------------------------------------------------------------------- |
| `enabled`                  | `false`     | 后台 Issue 轮询总开关，仅对已授权项目生效。                                                                              |
| `workflowPolicy`           | `direct_pr` | Issue 未附带 `agent-auto` / `agent-plan` 标签时的默认预设（`direct_pr`：0 卡点直通交付；`grill_plan`：1 卡点方案审批）。 |
| `maxAutomaticRepairCycles` | `2`         | 验证或独立审查未通过时的同会话自动返修轮数上限（`0`–`5`），超限后交付 `[WIP]` PR。                                       |
| `defaultBaseBranch`        | 自动探测    | 未配置项目级分支时的默认源/目标分支（如 `main`、`develop`）。                                                            |
| `pollIntervalSeconds`      | `60`        | 后台轮询 Gitea Issue 的间隔秒数（`30` / `60` / `120` / `300`）。                                                         |
| `evidenceRetentionDays`    | `90`        | DAG 运行产物与证据留存周期（`30`–`365` 天）。                                                                            |

### Gitea 身份与凭据解析

插件严格按主机绑定顺序解析凭据：

1. **Team Collab 成员名录**（可选联动 `team-collab`）：开启「优先匹配 Issue 指派人」时优先匹配指派人身份，否则使用全局或项目指定的 `giteaIdentityId`。
2. **本机 `gt`（Gitea CLI）登录态（含 `tea/config.yml` 回退）**：根据 `gitea-cli/hosts.yml` 中的服务端 URL 或 `ssh_host` 自动匹配，并通过 `gt auth status` / `gt auth token` 读取凭据（无 Keyring 的无头主机可用 `gt auth login --credential-store file` 或 `GITEA_TOKEN_<HOST>`）；若 `gt` 未安装或未覆盖该主机，按只读文件方式回退旧版 `tea/config.yml`（不调用 `tea` 子进程）。
3. **环境变量**：`GITEA_TOKEN_<HOST>`（主机绑定）、搭配匹配 HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST` 的 `GITEA_TOKEN`，或裸 `GITEA_TOKEN`（仅附加到已知 HTTPS Gitea 服务端）。

> 明文 `http://` 地址与未绑定主机绝不会附加任何 Token。

## 2. 触发标签与工作流预设

在已授权仓库的 Gitea Issue 上添加以下标签即可自动触发：

- **`agent-auto` / `agent:auto`（`direct_pr`，0 卡点）**：认领 Issue 并创建隔离 worktree，按 TDD 完成编码、工作区验证（`typecheck` / `tsc` / `go vet` / `cargo check`）与只读独立审查，失败时自动返修并最终创建 PR。
- **`agent-plan` / `agent:plan`（`grill_plan`，1 卡点）**：先输出 Grilling 关键决策质询与实现方案，在 **Gitea Workflow** 面板经单次人工确认后自动完成编码、质量门禁与 PR 交付。

## 3. 统一工作台面板

在任意工作区侧边栏打开 **Gitea Workflow** 面板（或通过 Command Center 执行 `打开 Gitea Workflow`）：

- **DAG 工作流**：查看运行状态（排队中、运行中、等待审批、已阻塞、已成功、已失败、已取消），回复 Agent 交互提问，审批或拒绝门禁步骤，重试失败步骤，或取消/恢复运行。
- **审查卡片**：查看代码变更统计、逻辑验证矩阵、多端截图、阶段 1/阶段 2 审查徽章与审计时间线；一键批准并交付 PR，或附带快捷标签退回修改。

## 4. 多语言支持（English / 简体中文）

所有客户端面板、Command Center 入口及全局/项目设置界面均自动跟随 Paseo 客户端语言（`en` / `zh-CN`）。在独立预览沙盒（`npm run preview` 或 GitHub Pages）中可通过 `?lang=zh-CN` 切换为简体中文界面。
