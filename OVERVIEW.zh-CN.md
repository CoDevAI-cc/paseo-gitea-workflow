# Gitea Workflow

Gitea Workflow 在 Paseo 内把 Gitea Issue 变成经过审查的 Pull Request。给 Issue 打上触发标签后，插件自动认领、创建隔离的 Git Worktree、让编码智能体完成实现、执行验证与独立审查门禁，并把 PR 交付回你的 Gitea 服务端；需要时可以在关键节点插入人工审批。

## 工作方式

1. **仓库发现**：通过每个项目的 Git `origin` 识别 Gitea 服务端、`owner/repo`；自动忽略 `github.com` 与 `gitlab.com`。
2. **触发**：插件轮询已启用的项目，寻找带就绪标签（默认 `agent-ready`）且附有 `agent-auto` 或 `agent-plan` 的 Issue。`agent-auto` 走零卡点 `direct_pr` 流水线；`agent-plan` 走 `grill_plan`，在编写任何代码之前先暂停等你确认方案。
3. **实现与验证**：编码智能体在隔离 Worktree 中工作。随后质量门禁运行你的 typecheck、lint 与测试脚本，并由只读审查智能体独立审查；发现问题会自动恢复编码会话返修（默认最多 2 轮）。门禁全部通过后创建正式 PR；耗尽轮次仍有阻塞时改为交付 `[WIP]` PR。
4. **审查**：每次运行都会出现在工作区面板中，包含实时 DAG 步骤、智能体在运行中向你提出的问题、审批/拒绝按钮，以及测试结果、截图、diff 与审查审计轨迹等证据。

## 凭据与身份

插件不会向无法确认是自己 Gitea 的服务端发送任何 Token。凭据按主机解析，优先级为：`GITEA_TOKEN_<HOST>` 环境变量（如 `GITEA_TOKEN_GITEA_CORP_COM`）、URL 或 SSH 主机匹配的本机 `gt`（Gitea CLI）登录（`gt` 缺失或未覆盖时按文件只读回退旧版 `tea/config.yml`）、搭配匹配 HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST` 的 `GITEA_TOKEN`，以及可选 Team Collab 插件中的成员身份。裸 `GITEA_TOKEN` 只在该主机被其他来源确认是 Gitea 时才会使用；任何 Token 都不会经明文 `http://` 传输。新建 Worktree 中的提交使用匹配成员的作者姓名、邮箱与 SSH 密钥。

## 前置准备

- **Gitea**：面向自建 Gitea 服务端。Issue 轮询需要一个能读取 Issue 并创建 Pull Request 的 Token。
- **Issue 标签**：给 Issue 添加 `agent-ready`（或你配置的就绪标签），并附 `agent-auto`（全自动交付）或 `agent-plan`（方案确认卡点）。
- **宿主机工具**：Paseo Daemon 所在主机需要 `git`；`gt`（Gitea CLI）为可选，用于自动发现登录态（无 Keyring 的无头主机可使用 `--credential-store file` 或 `GITEA_TOKEN_<HOST>`）。

## 配置

先全局启用插件，再逐个项目授权；未授权的项目不会被查询。项目级可覆盖就绪标签、基准分支、工作流策略（`direct_pr` / `grill_plan`）、Gitea 身份以及交给编码与审查智能体的提示词模板。全局配置覆盖轮询间隔（默认 60 秒）、并发运行上限（3）、自动返修轮数（2）、运行期间写回 Issue 的标签（`agent-in-progress`、`agent-reviewed`）以及证据留存期（默认 90 天，到期自动清理）。

## 已知限制

- 后台轮询在 Paseo 客户端连接或插件 RPC 执行时启动；纯无头重启的 Daemon 在此之前保持休眠。
- `agent-harness` 角色路由与 Team Collab 实时名录联动仅在暴露 `paseo.plugins.invoke` 的宿主机上生效；其他环境下回落到 `gt` 与环境变量凭据及静态配置。
- 运行状态与证据保存在 Daemon 主机的 Paseo 主目录下（默认 `~/.paseo`），不会发送给插件作者。
