# Design

## Approach

采用“单一 `gt` 适配模块（`server/gt-auth.ts`）+ 仅读文件 `tea/config.yml` 渐进回退模块（`server/tea-fallback.ts`）”的双层结构。主链路以 `gt` v2 为优先发现源，同时在 `gt` 缺失或未覆盖某主机时通过本地文件只读回退保持存量节点兼容，避免把 `tea` 子进程重新引入运行时。

## Key Decisions

1. **`gt` 优先与 `tea/config.yml` 仅读文件回退**：
   - `GiteaIdentityBridge.loadIdentities()` 按 `team-collab` → `gt` → `tea` 顺序去重合并；重叠账号不触发重复 `gt auth token` 调用。
   - `server/tea-fallback.ts` 不调用任何 `tea` 子进程；`parseTeaConfigYaml()` 在 URL 非 `https://` 时直接将 token 置空；`teaLoginBindsHost()` 仅匹配 `giteaUrl` hostname/host 或 `ssh_host`，绝不按 `loginName` 模糊匹配。
   - 独立 `ProjectGiteaResolver`（未注入 `identityBridge`）在 `gt` 无 token 时同样按 `gt` → `tea/config.yml`（HTTPS 且 host-bound）→ `env` → `anonymous` 降级。
2. **环境变量端点仅限 `https://` 并严格核验主机/端口**：
   - `resolveEnvBoundEndpoint()` 读取 `GITEA_INSTANCE_URL || GITEA_CLI_HOST`，经 `parseGiteaEndpoint()` 校验 `origin.startsWith("https://")`（大小写不敏感）。
   - `https` 远端同时比较 `hostname` 与有效端口（默认 `443`）；`ssh`/`scp` 远端比较去端口后的 `hostname`；`http` 远端直接返回 `null`。仅匹配时才计入 `knownGiteaHost` 并允许附加 `GITEA_TOKEN`。
3. **子进程配置目录注入与环境净化**：
   - `buildSanitizedGtEnv(baseEnv, configDir)` 剥离 9 个会污染 `gt auth` 的变量：`GITEA_TOKEN`、`GITEA_CLI_HOST`、`GITEA_INSTANCE_URL`、`GITEA_INSTANCE_INSECURE`、`GITEA_SERVER_URL`、`GITHUB_SERVER_URL`、`GITEA_CLI_USER`、`GITEA_CLI_REPO`、`GITEA_INSTANCE_SSH_HOST`。
   - `readLocalMetadata()` 记录命中的配置目录及 `hostConfigDirMap` / `accountConfigDirMap`，`listAccounts()` 与 `fetchToken()` 按归属显式注入 `GITEA_CLI_CONFIG_DIR`（显式传入空目录时使用 `configDirs[0]`）。
   - `parseGtHostsYaml()` 按缩进解析 `gt` v2.3.0 的无引号带端口/子路径 URL key 以及 inline 空对象（如 `alice: {}`）。
4. **命令级 + 总预算双层超时静默降级与并发去重**：
   - `GtAuthClient` 默认 `commandTimeoutMs = 5000`、`totalBudgetMs = 10000`；`invokeGtWithBudget()` 按剩余预算透传 `timeoutMs` 与 `AbortSignal`，预算耗尽或发生 `killed` / `ETIMEDOUT` / `ENOENT` 时静默降级（`listAccounts()` 回退 `hosts.yml` 元数据且 `canFetchToken: false`，`fetchToken()` 返回 `""`），绝不抛错。
   - `listAccounts()`、`fetchToken()`（键为 `configDir::baseUrl::user`）与 `GiteaIdentityBridge.loadIdentities()`（键为 `paseo` 引用或 `NO_PASEO_KEY`）均实现 in-flight Promise 去重，防止并发项目诊断引发子进程风暴。
5. **旧身份兼容与 fail-closed 边界**：
   - 保留 `shared/types.ts` 中 `"tea"` 枚举兼容；去重时把 `"tea:<loginName>"` 记录在内部字段 `legacyAliases`（不输出到公开 DTO）；`resolveIdentityForHost()` 支持精确匹配 `gt:<user>@<host>`、`user@host`、`tea:<name>`、`legacyAliases` 与用户名简写。
   - 显式指定但未命中的身份（如 `tea:ghost`）返回 `missing_identity`，跨主机返回 `host_mismatch`，缺 token 返回 `missing_token`，绝不泄露其他账号或裸 `GITEA_TOKEN`。
   - `IssueRunIndexStore.ensureLoaded()` 改为逐条校验，丢弃未知旧 `identitySource` 字段而非整表抛弃在途记录。

## Verification

- 单元与集成测试：`npm test`（36 files / 267 tests，含 `tests/gt-auth.test.ts`、`tests/resolver.test.ts`、`tests/identity-bridge.test.ts`、`tests/schema.test.ts`、`tests/store.test.ts`）。
- 静态与打包检查：`npm run typecheck`、`npm run lint`、`npm run format:check`、`npm run pack:check`。
- 独立只读复审：R1 `CHANGES_REQUESTED` → 修复提交 `e029b3f` / `0d7f2f0` / `c076797` → R2 `APPROVE`（审查员 `afee2308`）。
