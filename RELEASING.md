# 版本与 Tag 发布规范 (Versioning & Release Rules)

本项目遵循语义化版本（SemVer 2.0.0）与 Paseo 插件市场（Paseo Registry）发布规范。

## 1. 版本号与 Git Tag 规则

- **`package.json` 版本号**：严格采用 `MAJOR.MINOR.PATCH`（如 `0.10.1`、`0.11.0`、`1.0.0`），预发布版本使用连字符后缀（如 `0.11.0-rc.1`）。
  - `PATCH`：向后兼容的缺陷修复、文档或工作台视觉微调（如 `v0.10.1`）。
  - `MINOR`：向后兼容的新增工作流预设、RPC、步骤适配器或 UI 视图增强（如 `v0.11.0`）。
  - `MAJOR`：破坏性协议变更、设置 Schema 不兼容升级、DAG 运行状态文件格式不兼容或最低运行时跃迁（如 `v1.0.0`）。
- **Git Tag 命名**：统一使用小写 `v` 前缀对应 `package.json` 中的 `version`，即 `vX.Y.Z`（例如 `package.json` 为 `"0.10.1"` 时，Tag 必须为 `v0.10.1`）。
- **提交与标签绑定**：每次发版使用独立的版本提交（如 `chore(release): v0.10.2`），同步更新 `package.json`、`README.md` / `README.zh-CN.md` 版本徽章，并在该提交上打附注标签。
- **Tag 一致性校验**：推送 `v*` Tag 会自动触发 [`.github/workflows/release.yml`](./.github/workflows/release.yml)，校验 Tag 格式符合 `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$` 且 `tag === "v" + package.json.version`，通过全量校验后生成 GitHub Release 并附带 `npm pack` 产出的 `.tgz` 分发包。
- **注册表同步（git 源插件）**：Paseo Registry 对 git 源插件只记录审核通过时的 commit 快照（`artifact.commit`），`getpaseo/plugins` 的 `bump.yml` 仅自动检测 npm 源。为实现发版自动同步，本仓库提供 `npm run registry:sync`（`scripts/sync-paseo-registry.mjs`）：当仓库 Secrets 中配置了具备 fork 与 PR 权限的 `REGISTRY_PR_TOKEN` 时，`release.yml` 会在发版后自动向 `getpaseo/plugins` 提交更新 `plugins/codevai-cc/gitea-workflow.json` 的 Bump PR；未配置时则运行 `npm run registry:check` 并在 pin 落后时给出 warning，需手动在 `getpaseo/plugins` 提交或请求 re-pin 至 `vX.Y.Z`。`npm run registry:check` 在注册表 pin 落后于 Tag 时以退出码 `2`（`EXIT_PIN_LAG`）退出，其余错误以 `1` 退出。

## 2. Paseo 兼容性与 Schema 演进规则

- **`requirements.paseo`**：在 [`paseo-plugin.json`](./paseo-plugin.json) 中仅声明经验证的最低 Paseo 版本下限（当前为 `>=0.17.3`），不预设无依据的版本上限；仅当确认上游某版本存在破坏性变更时才补充上界。
- **宿主机设置演进**：已发布版本的 `giteaSettingsDefinition`（`shared/settings.ts`，`scope: "host"`）须保持向后兼容：禁止使用 `.catch()` / `.transform()` / `.pipe()` 包裹持久化 Schema，未知或非法的持久化字段必须按字段回落默认值，且 Schema 必须可通过 `z.toJSONSchema()` 干净序列化（由 `tests/settings-schema.test.ts` 自动化守卫）。仅结构破坏性变更才引入 Schema 迁移。
- **RPC 契约守卫**：`shared/contracts.ts` 与 `shared/workflow-rpc-contracts.ts` 导出的每个 `*Rpc` 契约必须在 `index.server.ts` 中通过 `server.handle(...)` 注册处理器，命名匹配 `/^[a-z][a-z0-9._-]*$/`（由 `tests/server-entry.test.ts` 自动化守卫）。
- **零外部运行时依赖**：所有 `client/`、`server/`、`shared/` 代码仅允许引用 `@getpaseo/plugin*`、`react`、`react-native`、`zod`、`@tanstack/react-query` 与服务端 `node:*` 内置模块（由 `tests/host-modules.test.ts` 自动化守卫）。
- **标准版降级路径**：跨插件委托（`workflow.step.dispatch`）、`agent-harness` 路由与 `team-collab` 名录联动在宿主机未暴露 `paseo.plugins.invoke` 时必须安全降级（回落静态插件设置、本机 `gt` 登录与 `GITEA_TOKEN*` 环境变量），由 `tests/host-capabilities.test.ts` 守卫。

## 3. 文档与插件市场合规规则

- **双语一致性**：`README.md` / `README.zh-CN.md` 与 `OVERVIEW.md` / `OVERVIEW.zh-CN.md` 必须成对同步维护；版本徽章在 `README.md` 与 `README.zh-CN.md` 中必须同时存在且一致（`npm run release:prepare` 依赖该约定自动更新）。
- **OVERVIEW 合规性**：`OVERVIEW.md` 与 `OVERVIEW.zh-CN.md` 专供 Paseo 插件市场详情页使用，禁止出现 `paseo plugin add`、`npm install`、`npm i` 命令、徽章或更新日志。
- **截图安全保密**：`assets/screenshots/*.png` 必须通过 `npm run screenshots` 基于 `preview/showcase.ts` 中的**全虚构脱敏数据**（`acme` 示例仓库、`mac-studio-01` 示例节点、`*.acme.example` 示例域名、`gta_••••••••9f2a` 假掩码）生成；**严禁**直接截取真实生产环境、真实工作区、内部域名或未脱敏凭据。`paseo-plugin.json` 的 `media` 列表与 `assets/screenshots/` 必须保持一致。
- **保密要求**：文档、`npm pack` 产物与工作流产物（审查证据、截图管道输出）中严禁出现真实生产环境地址、真实成员邮箱或未脱敏凭据；Gitea Token 仅允许以掩码形式出现在文档示例中。

## 4. 发版前检查清单与一键准备

可使用一条命令自动更新 `package.json` 版本与双语 README 徽章、执行全量校验并生成发版提交与附注 Tag（推荐）：

```bash
# 预览将要执行的版本变更（不写文件）
npm run release:prepare -- patch --dry-run

# 自动校验、提交并打 Tag（加 --push 则直接推送触发 release.yml / announce.yml）
npm run release:prepare -- patch --push
```

或手动执行校验：

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run pack:check
```

手动打 Tag 时推送显式 Tag（禁止 `git push --tags`）：

```bash
git tag -a v0.10.2 -m "Release v0.10.2"
git push origin main v0.10.2
```

## 5. 发版后：注册表 pin 与宿主机更新

```bash
# 1. 注册表 pin 必须与 Tag 一致（package.json ↔ origin tag ↔ registry artifact.commit）
npm run registry:check

# 2. 不一致时：自动向 getpaseo/plugins 提交 Bump PR（需 Classic PAT public_repo 权限，或配置仓库 Secret REGISTRY_PR_TOKEN）
npm run registry:sync -- --dry-run
npm run registry:sync -- --tag v0.10.2

# 3. 若未配置自动化 Token，也可在 getpaseo/plugins 审核 PR 中回复目标 ref（如 v0.10.2）请求重新 pin，然后重跑检查

# 4. 各宿主机更新并重载
paseo plugin update gitea-workflow
paseo plugin reload gitea-workflow
paseo plugin logs gitea-workflow
```

- **首次提交注册表**：本插件当前尚未收录进 [getpaseo/plugins](https://github.com/getpaseo/plugins)。首次收录需在该仓库新增 `plugins/codevai-cc/gitea-workflow.json`（格式参照已收录的 `plugins/codevai-cc/team-collab.json`：`repository.commit` 与 `artifact.commit` 均固定到发版 commit）并提交审核；收录后 `registry:check` / `registry:sync` 才会生效。
- 从 **git 源安装切换为 registry 安装之前**，先运行 `npm run registry:check`；注册表 pin 落后于 Tag 时脚本以退出码 `2`（`EXIT_PIN_LAG`）退出（其余错误为 `1`），此时直接切换会静默降级。
- `paseo plugin ls` 不显示版本号；确认宿主机实际运行的版本请查看插件 checkout 的 `git describe --tags` 或 `package.json`。
