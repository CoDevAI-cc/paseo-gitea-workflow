[English](./README.md) | [简体中文](./README.zh-CN.md)

<p align="center">
  <img src="assets/logo.svg" width="120" height="120" alt="Gitea Workflow logo">
</p>

<p align="center">
  <a href="https://github.com/CoDevAI-cc/paseo-gitea-workflow/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/CoDevAI-cc/paseo-gitea-workflow/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Paseo 0.17.3 or later" src="https://img.shields.io/badge/Paseo-0.17.3%2B-8b5cf6">
  <img alt="Node 22.13 or later" src="https://img.shields.io/badge/Node-22.13%2B-339933">
  <img alt="Desktop, web and mobile" src="https://img.shields.io/badge/runs%20on-desktop%20%C2%B7%20web%20%C2%B7%20mobile-0ea5e9">
  <img alt="Version 0.11.0" src="https://img.shields.io/badge/version-0.12.1-10b981">
  <img alt="Apache-2.0 License" src="https://img.shields.io/badge/license-Apache--2.0-blue">
</p>

# Gitea Workflow (`@paseo-plugin/gitea-workflow`)

面向 Paseo 的 Gitea Issue 到 PR 自动化研发流水线与质量门禁工作台插件。

## 核心能力

1. **零配置 Gitea 仓库发现与多身份凭据解析**：根据项目 Git `origin` 远端自动匹配自建 Gitea 实例与 `owner/repo`，按优先级复用可选的 `team-collab` 成员身份、本机 `gt`（Gitea CLI）登录态（`gt auth status` / `gt auth token` + `gitea-cli/hosts.yml`）、仅读文件的旧版 `tea/config.yml` 渐进回退（不启动 `tea` 子进程）或环境变量（`GITEA_TOKEN_<HOST>`，以及通过 HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST` 绑定的 `GITEA_TOKEN`）。凭据仅在该项目主机是已知的 Gitea 服务端时才会附加（通过 `GITEA_TOKEN_<HOST>` 变量、匹配的 HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST`、`gt` / `tea` 登录 URL/ssh_host 或身份绑定的服务端 URL 识别）；裸 `GITEA_TOKEN` 永远不会发送到未绑定主机，且任何 Token 都不会经明文 `http://` 传输。
2. **进程内嵌 DAG 工作流引擎**：直接在插件进程内运行 `direct_pr`（0 卡点直通交付）与 `grill_plan`（1 卡点质询确认）预设流水线，管理步骤执行、人工交互问答、审批门禁与产物留存。
3. **自动质量门禁与同会话返修**：执行工作区验证（`typecheck` / `tsc` / `go vet` / `cargo check`）与只读独立审查，失败时在同会话内自动返修（最多 `maxAutomaticRepairCycles` 次，默认 `2` 次），耗尽后交付 `[WIP]` PR 避免工作区滞留。
4. **统一工作台与设置面板**：注册 **Gitea Workflow** 工作区面板（切换「DAG 工作流」与「审查卡片」）、Command Center 快捷入口（`打开 Gitea Workflow`）以及全局/单项目配置页面，原生支持 English 与简体中文 (`zh-CN`) 双语切换。

## 界面预览

> **在线交互沙盒（免安装体验）：** [打开 Acme Corp 演示环境](https://codevai-cc.github.io/paseo-gitea-workflow/)（100% 虚构数据；附加 `?lang=zh-CN` 可切换简体中文）。

以下截图均由 `npm run screenshots` 基于 `preview/` 沙盒中的**全虚构数据**生成：

|                       DAG 工作流                        |                       审查卡片                       |
| :-----------------------------------------------------: | :--------------------------------------------------: |
| ![DAG 工作流面板](assets/screenshots/workflow-runs.png) | ![审查卡片面板](assets/screenshots/review-cards.png) |

|                       插件设置                        |                           移动端工作流                            |
| :---------------------------------------------------: | :---------------------------------------------------------------: |
| ![插件设置页面](assets/screenshots/host-settings.png) | ![移动端 DAG 工作流](assets/screenshots/workflow-runs-mobile.png) |

本地体验交互沙盒（免安装，纯虚构 Acme 数据）：`npm run preview`（默认 `http://127.0.0.1:5179`）。

## 标准版 Paseo 与修改版 Paseo 能力对照

| 能力项                                                 | 标准版 Paseo (`>=0.17.3`)                                               | 修改版 Paseo（`custom-features`）                                 |
| :----------------------------------------------------- | :---------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 内嵌 DAG 引擎、工作台面板、设置页面、`gt`/环境变量鉴权 | 原生支持                                                                | 原生支持                                                          |
| 后台 Issue 轮询器唤醒                                  | 客户端连接（`gitea.poller.bootstrap`）或工作区/智能体生命周期 Hook 触发 | 同左（通过 RPC / 生命周期 Hook 捕获 `context.paseo`，无无头冷启） |
| 未接入 `agent-harness` 时的模型选择                    | 探测宿主 `providers.listModels` 默认模型，或回落 `<provider>/default`   | 未接入时同左；接入 `agent-harness` 后启用四档矩阵路由             |
| `agent-harness` 分阶段角色与切片路由                   | 优雅降级停用，回落静态插件配置                                          | 探测到 `paseo.plugins.invoke` 与 `agent-harness` 时自动激活       |
| `team-collab` 成员名录与凭据同步                       | 读取本机 `gt` 与 `GITEA_TOKEN*`（及已有磁盘名录文件）                   | 通过 `paseo.plugins.invoke` 实时联动并保留 `gt` 回退              |
| 跨插件远程步骤委托（`workflow.step.dispatch`）         | 不支持（内置步骤与 `gitea.*` 本地适配器原生执行）                       | 支持通过 `paseo.plugins.invoke` 委托外部插件步骤                  |

> **无客户端冷启动说明**：本插件严格使用 Paseo 官方公开插件 SDK（`context.paseo`），不建立独立后台 WebSocket 连接。后台轮询器会在任意 Paseo 客户端（App / Web / Desktop）加载插件时通过 `gitea.poller.bootstrap` 自动启动，或由服务端 `workspace.create.after` / `agent.create.after` / `gitea.*` RPC 触发唤醒；若 Daemon 重启后既无客户端连接也无任何工作区/智能体操作，轮询器不会在纯无头状态下自动启动。

## 前置条件与宿主机数据

- **Paseo**：`>= 0.17.3`（已在 `paseo-plugin.json` 中声明）
- **宿主机 CLI 工具**：`git`（必需，用于解析远端与配置 worktree 提交者身份）；`gt`（可选，Gitea CLI，用于自动发现 Gitea 登录态；无系统 Keyring 的无头节点可用 `gt auth login --credential-store file`、`GITEA_TOKEN_<HOST>` 或 `team-collab`）；`ocr`（可选，用于在审查提示词中解析 `open-code-review-delegate` 规则）。
- **宿主机数据目录**：`<PASEO_HOME>/plugins/gitea-workflow/`（`tasks.json`、`issue-index.json`）与 `<PASEO_HOME>/workflows/`（DAG 运行状态与产物）。
- **运行时依赖**：零第三方 npm 运行时依赖。

> **信任边界**：Paseo 插件为非沙箱可信代码。服务端代码以宿主机 Paseo Daemon 操作系统用户权限运行，客户端扩展运行在 Paseo App 进程内。

## 安装方式

仓库地址：`https://github.com/CoDevAI-cc/paseo-gitea-workflow`

### 1. 从 GitHub 直接安装

```bash
paseo plugin install git:CoDevAI-cc/paseo-gitea-workflow
```

如需锁定分支或发布标签：

```bash
paseo plugin install git:CoDevAI-cc/paseo-gitea-workflow --ref main
```

### 2. 本地克隆开发安装

```bash
git clone https://github.com/CoDevAI-cc/paseo-gitea-workflow.git
cd paseo-gitea-workflow
npm install
npm run typecheck && npm test && npm run lint && npm run format:check
paseo plugin install /absolute/path/to/paseo-gitea-workflow
```

本地修改源码后执行热重载：

```bash
paseo plugin reload gitea-workflow
```

### 3. 验证状态

确认 `~/.paseo/config.json` 中 `"pluginsEnabled": true`，然后执行：

```bash
paseo plugin ls
```

前往 **Settings → Plugins → Gitea Workflow** 开启全局开关并逐项目授权。完整配置与操作说明请参阅 [使用指南](./docs/guide.zh-CN.md)。

## 许可证

[Apache-2.0](./LICENSE)
