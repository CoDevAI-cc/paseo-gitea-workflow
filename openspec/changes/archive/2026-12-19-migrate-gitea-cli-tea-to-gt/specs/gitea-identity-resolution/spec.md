## ADDED Requirements

### Requirement: gt 优先解析与多源去重合并

系统 SHALL 以 `server/gt-auth.ts`（`GtAuthClient`）作为本地 Gitea CLI 账号的主发现源，解析 `gitea-cli/config.yml` 与 `hosts.yml`（含 inline 空对象 `alice: {}`）并调用 `gt auth status --no-input --json`，过滤 `credential_store === "environment"` 条目后生成 `gt:<user>@<host>` 记录；系统 SHALL 仅对未归属 `team-collab` 且 `credential_available === true`、`method !== "ssh"` 的 HTTPS 账号调用 `gt auth token --no-input`，且 MUST 仅在 exit 0、非空且不含控制字符时采信 stdout。

#### Scenario: gt 与 team-collab 或 tea 并存时按优先级去重

- **WHEN** `team-collab`、`gt` 与 `tea/config.yml` 同时包含同一主机的同一用户
- **THEN** 系统按 `team-collab` → `gt` → `tea` 优先级保留单条身份记录，不产生重复项
- **AND** 重叠的 `team-collab` 成员不会触发额外的 `gt auth token` 调用，且独立 `gt` 账号优先于 `tea` 返回（`source: "gt"`）

#### Scenario: gt auth token 非零退出时拒信输出

- **WHEN** `gt auth token` 返回非零退出码（如 exit 4 或 exit 1）或 stdout 含控制字符
- **THEN** `GtAuthClient.fetchToken()` 返回空字符串 `""`，绝不将 stderr 或异常 stdout 作为 token 使用

### Requirement: gt 缺失或未覆盖时仅读文件回退 tea/config.yml

系统 SHALL 通过 `server/tea-fallback.ts` 在 `gt` 不可用（如 `ENOENT`）或未覆盖目标主机/账号时，按只读文件方式渐进回退读取本地 `tea/config.yml`；该回退 MUST NOT 派生任何 `tea` 子进程，MUST 严格按 `giteaUrl` hostname/host 或 `ssh_host` 绑定主机（禁止按 `loginName` 模糊匹配），且 MUST 对非 `https://` 的 `tea` 登录条目剥离 token 为 `""`。

#### Scenario: gt ENOENT 时回退 tea/config.yml 获取同主机 HTTPS token

- **WHEN** `gt` 返回 `ENOENT` 且本地 `tea/config.yml` 存在指向同一 HTTPS 主机的登录项
- **THEN** `ProjectGiteaResolver` 与 `GiteaIdentityBridge` 返回 `authSource: "tea"` / `source: "tea"` 及对应 token
- **AND** 当 `tea/config.yml` 登录项 URL 为明文 `http://` 时，token 始终为 `""` 且 `authSource` 为 `"anonymous"`

### Requirement: 旧版 tea:<name> 身份标识兼容

系统 SHALL 在 `shared/types.ts` 的身份与诊断枚举中保留 `"tea"` 作为兼容来源值，并在 `server/identity-bridge.ts` 去重 `tea` 登录项时将 `"tea:<loginName>"` 记录到内部 `legacyAliases`（不输出到 `toIdentitySummary()` 或 `toActiveGiteaIdentity()`）；当 `preferredIdentityId` 为 `"tea:<name>"` 时，系统 SHALL 先匹配精确 ID 与 `legacyAliases`，未命中时再按去前缀后的名称匹配 `team-collab` 或 `gt` 身份。

#### Scenario: 已切换 gt 后旧配置 tea:<name> 平滑解析到 gt 身份

- **WHEN** 宿主或项目设置仍保存 `preferredIdentityId: "tea:<name>"`，且该账号已由 `gt` 接管（无论 `tea/config.yml` 是否仍存在）
- **THEN** `resolveIdentityForHost()` 平滑返回对应的 `gt`（或 `team-collab`）身份记录而无需立即修改用户配置

### Requirement: 环境变量端点 HTTPS 主机绑定校验

系统 SHALL 在 `ProjectGiteaResolver.resolveEnvBoundEndpoint()` 中支持 `gt` v2 标准变量组合：`GITEA_TOKEN` 搭配 `GITEA_INSTANCE_URL`（优先）或 `GITEA_CLI_HOST`；端点经 `parseGiteaEndpoint()` 解析且 MUST 为 `https://`；对于 `https` 远端必须同时校验 `hostname` 与有效端口（默认 `443`），对于 `ssh`/`scp` 远端必须校验去端口后的 `hostname`，对于 `http` 远端直接返回 `null`。

#### Scenario: GITEA_INSTANCE_URL 或 GITEA_CLI_HOST 匹配时附加 GITEA_TOKEN

- **WHEN** 仓库远端为 `https://git.v2.example:8443/org/app.git` 且设置 `GITEA_TOKEN` 与 `GITEA_INSTANCE_URL=https://git.v2.example:8443`（或 SSH 远端匹配 `GITEA_CLI_HOST`）
- **THEN** 系统将该主机视为已绑定 Gitea 服务端并返回 `authSource: "env"` 与该 `GITEA_TOKEN`

#### Scenario: 主机/端口不匹配或明文 http:// 时拒绝泄露 GITEA_TOKEN

- **WHEN** `GITEA_INSTANCE_URL` 指向其他主机、端口不一致或使用 `http://`
- **THEN** `resolveEnvBoundEndpoint()` 返回 `null`，`token` 为 `""` 且 `authSource` 为 `"anonymous"`

### Requirement: gt 子进程 GITEA_CLI_CONFIG_DIR 注入、环境净化与参数校验

系统 SHALL 在每次调用 `gt` 子进程前通过 `buildSanitizedGtEnv(baseEnv, configDir)` 剥离 9 个污染变量（含 `GITEA_TOKEN`、`GITEA_CLI_HOST`、`GITEA_INSTANCE_URL`、`GITEA_INSTANCE_INSECURE` 等）并显式写入归属目录至 `GITEA_CLI_CONFIG_DIR`；`fetchToken()` MUST 大小写不敏感地校验 `origin.startsWith("https://")`，以 `endpoint.baseUrl` 作为 `--host`，并拒绝 `-` 开头、含空白或控制字符的用户名。

#### Scenario: 剥离全部 9 个污染变量并按目录注入 GITEA_CLI_CONFIG_DIR

- **WHEN** `GtAuthClient` 使用 `configDirs: [customDir]` 初始化，且调用方 `env` 未设置 `GITEA_CLI_CONFIG_DIR` 但包含 `GITEA_TOKEN`、`GITEA_CLI_HOST`、`GITEA_INSTANCE_URL`、`GITEA_INSTANCE_INSECURE`、`GITEA_SERVER_URL`、`GITHUB_SERVER_URL`、`GITEA_CLI_USER`、`GITEA_CLI_REPO` 或 `GITEA_INSTANCE_SSH_HOST`
- **THEN** 传入 `runGt` 的 `env` 已删除上述全部 9 个污染变量，且 `env.GITEA_CLI_CONFIG_DIR === path.resolve(customDir)`
- **AND** 多目录场景按账号/主机归属分别注入对应目录（显式 `configDirs` 无文件时取 `configDirs[0]`）

#### Scenario: 拦截大写 HTTP://、非法 URL 与 flag 形态用户名

- **WHEN** 调用 `fetchToken("HTTP://git.plain.example", "jerry")`、`fetchToken("not-a-url", "jerry")` 或 `fetchToken("https://git.ok.example", "--sudo")`
- **THEN** 直接返回 `""` 且不调用 `runGt`

### Requirement: 命令级与总预算双层超时降级及并发去重

系统 SHALL 为 `GtAuthClient` 提供可配置的 `commandTimeoutMs`（默认 `5000ms`）与 `totalBudgetMs`（默认 `10000ms`）；每次 `gt` 调用通过 `invokeGtWithBudget()` 按剩余预算透传 `timeoutMs` 与 `AbortSignal`，当预算耗尽、调用挂起或抛出 `killed` / `ETIMEDOUT` 等异常时 MUST 静默降级（`listAccounts()` 回退 `hosts.yml` 元数据且 `canFetchToken: false`，`fetchToken()` 返回 `""`）且不抛错；`listAccounts()`、`fetchToken()` 与 `GiteaIdentityBridge.loadIdentities()` SHALL 对并发 in-flight 调用进行 Promise 去重。

#### Scenario: gt 子进程挂起或超预算时快速降级

- **WHEN** `runGt` 永不 resolve、`budgetDeadlineMs` 已耗尽，或抛出 `{ killed: true, code: "ETIMEDOUT" }`
- **THEN** `listAccounts()` 返回 `hosts.yml` 元数据（无 token）且 `fetchToken()` 返回 `""`，总耗时受预算约束且不抛异常

#### Scenario: 并发调用共享单次 in-flight 请求

- **WHEN** 通过 `Promise.all` 并发调用两次 `fetchToken(hostUrl, user)` 或两次 `loadIdentities(paseo)`
- **THEN** 相同 `configDir::baseUrl::user` 的 `fetchToken()` 仅触发 1 次 `runGt`，相同 `paseo` 引用的 `loadIdentities()` 仅触发 1 次 `auth status` 与每独立账号 1 次 `auth token`

### Requirement: 未命中身份 fail-closed 与持久化索引容错

当调用方显式指定 `preferredIdentityId` 且未命中、绑定服务端不一致或缺少 token 时，系统 SHALL 分别返回 `missing_identity`、`host_mismatch` 或 `missing_token`，并由 `ProjectGiteaResolver` 以 `token: ""`、`authSource: "anonymous"` fail-closed 返回，MUST NOT 回退到其他账号或裸 `GITEA_TOKEN`；`IssueRunIndexStore.ensureLoaded()` SHALL 对 `issue-index.json` 逐条校验并剔除未知的 `identitySource` 字段，避免单条历史异常值导致整表丢失。

#### Scenario: 未命中 legacy ID 仍 fail-closed

- **WHEN** `preferredIdentityId` 为不存在的 `"tea:ghost"` 且环境中存在裸 `GITEA_TOKEN`
- **THEN** `resolveIdentityForHost()` 返回 `kind: "missing_identity"`，`ProjectGiteaResolver` 返回 `token: ""` 与 `authSource: "anonymous"`

#### Scenario: 磁盘索引含未知旧来源值时保留其余记录

- **WHEN** `issue-index.json` 中某条记录带有不在 `["team-collab", "gt", "tea", "env"]` 内的 `identitySource`
- **THEN** `ensureLoaded()` 剔除该记录的 `identitySource` 后仍保留其 `runId` 与其余合法记录
