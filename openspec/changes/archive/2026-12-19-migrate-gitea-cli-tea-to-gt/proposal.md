# Proposal

## Why

本机 Gitea CLI 已从 `tea` 切换至 `gt`（v2.3.0）。`@paseo-plugin/gitea-workflow` 此前仅通过读取 `tea/config.yml` 和调用 `tea login list` 发现本机登录态，存在以下问题：`gt` 账号默认存于系统 Keyring 且 `hosts.yml` 不含明文 Token；宿主环境中的裸 `GITEA_TOKEN` 或 `GITEA_INSTANCE_URL` / `GITEA_INSTANCE_INSECURE` 会干扰 `gt` 子进程行为；同时未安装 `gt` 的存量节点与已保存的 `tea:<name>` 配置仍需平滑过渡，不能因直接删除回退路径导致不可用。

## What Changes

- 新增无第三方依赖的 `server/gt-auth.ts` 作为 `gt` 主发现源：解析 `gitea-cli/config.yml` 与 `hosts.yml`（含无引号带端口/子路径 URL key、inline 空对象 `alice: {}`），调用 `gt auth status --no-input --json` 与 `gt auth token --no-input`，显式注入 `GITEA_CLI_CONFIG_DIR` 并剥离 9 个污染环境变量（含 `GITEA_INSTANCE_INSECURE`），实施单命令 5s / 总预算 10s 双层超时静默降级及 `listAccounts()` / `fetchToken()` in-flight 去重。
- 新增仅读文件的 `server/tea-fallback.ts` 作为渐进回退：不派生 `tea` 子进程，严格按 URL / `ssh_host` 绑定主机，非 `https://` 条目剥离 token；与 `gt` / `team-collab` 重叠时优先 `gt` / `team-collab` 并通过内部 `legacyAliases` 与 `tea:` 前缀回退保留旧 `preferredIdentityId: "tea:<name>"` 兼容。
- 更新 `server/resolver.ts`：新增 `resolveEnvBoundEndpoint()` 支持 `gt` v2 标准环境变量 `GITEA_TOKEN` + HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST` 主机绑定（`https` 远端核验 hostname + 端口，`ssh`/`scp` 核验 hostname）；统一使用大小写不敏感 `parseGiteaEndpoint()` 校验 `https://`，保持未命中 fail-closed 与明文 `http://` 拒发。
- 更新 `server/identity-bridge.ts`（含 `loadIdentities()` in-flight 去重与共享预算 deadline）、`shared/types.ts`（枚举支持 `"team-collab" | "gt" | "tea"`）、`server/diagnostics.ts`、`server/poller.ts`、`server/store.ts`（逐条校验并清理未知旧 `identitySource`）、`server/adapters/run-workspace.ts`、`client/host-settings.tsx`、中英 locales、`preview/showcase.ts`、脱敏截图与双语文档。
- 新增能力规格 `gitea-identity-resolution` 记录上述契约与安全不变量。

## Non-Goals

- 不保留 `tea` CLI 子进程调用（仅保留 `tea/config.yml` 只读文件回退）。
- 不修改 `giteaSettingsDefinition` 版本号（保持 v2）或引入持久化 settings 迁移。
- 不修改 `server/gitea-client.ts` 与 `server/adapters/*` 的 REST API 调用方式，也不变更 `package.json` 版本号。
- 不在本变更中为 SSH/SCP remote 读取 `GITEA_INSTANCE_SSH_HOST`（留作非阻断 LOW follow-up）。
