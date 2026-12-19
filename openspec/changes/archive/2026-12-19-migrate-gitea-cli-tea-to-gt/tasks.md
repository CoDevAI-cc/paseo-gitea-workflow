# Tasks

- [x] `f202578` 新增 `server/gt-auth.ts`，切换 `shared/types.ts`、`server/identity-bridge.ts`、`server/resolver.ts`、`server/diagnostics.ts`、`server/poller.ts`、`server/store.ts`（含逐条校验清理未知 `identitySource`）与 `server/adapters/run-workspace.ts` 到 `gt` 身份发现主链路。
- [x] `822a71f` 更新 `client/host-settings.tsx`、`client/locales/{en,zh-CN}.json`（`rosterGt`）、`preview/showcase.ts` 并通过 `npm run screenshots` 重出脱敏截图。
- [x] `2d55d38` 迁移测试套到 `gt`，新增 `tests/gt-auth.test.ts` 与 `tests/store.test.ts` 回归用例。
- [x] `f260aa4` 更新 `AGENTS.md`、`README.md`、`README.zh-CN.md`、`OVERVIEW.md`、`OVERVIEW.zh-CN.md`、`docs/guide.md`、`docs/guide.zh-CN.md`、`RELEASING.md` 与 `scripts/generate-release-promo.mjs`。
- [x] `e029b3f` 加固 `server/gt-auth.ts` 与 `tests/gt-auth.test.ts`：`GITEA_CLI_CONFIG_DIR` 注入与多目录归属、`commandTimeoutMs`/`totalBudgetMs` 双层超时静默降级、大小写不敏感 `https://` 与非 flag 用户名校验、`fetchToken()` in-flight 去重、剥离 `GITEA_INSTANCE_INSECURE` 与支持 `alice: {}` inline 空对象。
- [x] `0d7f2f0` 新增 `server/tea-fallback.ts`，恢复 `shared/types.ts` / 服务端 / `client/host-settings.tsx` 的 `"tea"` 枚举与仅读文件渐进回退、`GITEA_TOKEN` + HTTPS `GITEA_INSTANCE_URL`/`GITEA_CLI_HOST` 主机绑定、`legacyAliases` 与 `tea:<name>` 兼容、`loadIdentities()` in-flight 去重，并补齐 `tests/resolver.test.ts`、`tests/identity-bridge.test.ts`、`tests/schema.test.ts` 回归测试。
- [x] `c076797` 增量同步 `README.md`、`README.zh-CN.md`、`OVERVIEW.md`、`OVERVIEW.zh-CN.md`、`docs/guide.md`、`docs/guide.zh-CN.md` 与 `AGENTS.md`，补述 `tea/config.yml` 只读回退与 `gt` v2 环境变量绑定规则。
