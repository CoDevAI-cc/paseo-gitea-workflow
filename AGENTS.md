# Gitea Workflow: Agent Guide

Gitea Workflow (`@paseo-plugin/gitea-workflow`) is a Paseo plugin that turns Gitea issues into reviewed pull requests: it resolves self-hosted Gitea hosts and `owner/repo` targets from Git remotes and local credentials, runs `direct_pr` (0-gate) and `grill_plan` (1-gate) workflow presets in an embedded in-process DAG engine, executes automated quality gates with same-session repair, and contributes a unified workbench and settings UI.

## Repository Layout

- `index.client.tsx` — Client plugin entry (`addWorkspacePanel` for the DAG workflow / review cards panel, `addSettingsScreen`, and the `Open Gitea Workflow` Command Center item).
- `index.server.ts` — Daemon plugin entry (`registerSettings`, `handle` RPCs from `shared/contracts.ts` and `shared/workflow-rpc-contracts.ts`, and `capturePaseo(context.paseo)` on RPC invocation so the background issue poller can start).
- `client/` — React Native UI rendered by React Native Web on desktop/web and natively on iOS/Android (workflow runs panel, review panel, host and per-project settings screens, screenshot gallery).
- `server/` — Node.js (`>=22.13.0`) daemon modules: Gitea client, issue poller, embedded workflow runtime, DAG engine (`server/workflow-engine/`: definition compiler, scheduler, step executors, verification profiles), `direct_pr` / `grill_plan` preset registry, step adapters, `gt` auth client (`server/gt-auth.ts`), file-only `tea/config.yml` fallback (`server/tea-fallback.ts`), identity bridge (`team-collab` roster / `gt` / `tea` fallback / env credentials), agent-harness bridge, evidence manager, screenshot pipeline, task store.
- `shared/` — Pure logic shared by client and daemon: Zod RPC contracts (`contracts.ts`, `workflow-rpc-contracts.ts`), settings schema (`settings.ts`), prompt templates (`prompts.ts`), and workflow types.
- `scripts/` — Release automation (`prepare-release.mjs`, `registry-pin-check.mjs`, `sync-paseo-registry.mjs`, `generate-release-promo.mjs`) and the screenshot pipeline (`capture-screenshots.mjs`).
- `preview/` — Dev-only Vite + React Native Web showcase harness (`npm run preview`, fictional Acme Corp fixtures in `preview/showcase.ts` with shimmed host modules in `preview/host.tsx` / `preview/ui.tsx`). Excluded from `package.json` `files`.
- `tests/` — Vitest unit, component, host-module boundary, server-entry, and settings-schema guard tests. Excluded from `package.json` `files`.

## Verify Every Change

Run these checks before considering a change complete:

```bash
npm run typecheck
npm test
npm run lint
npm run format:check
npm run pack:check
```

For visual or interactive UI changes, also build or inspect the fictional preview sandbox:

```bash
npx vite build --config preview/vite.config.ts --outDir ../dist/preview-check
npm run preview
```

Refresh marketplace screenshots from the sandbox after meaningful UI changes (requires `npm i --no-save playwright`; uses system Google Chrome when available):

```bash
npm run screenshots
```

When reloading a local Paseo plugin checkout:

```bash
paseo plugin reload gitea-workflow
paseo plugin logs gitea-workflow
```

## Paseo Plugin Constraints

1. **Module Folders**: Paseo only bundles plugin modules under `client/`, `server/`, `shared/`, plus `index.client.tsx` and `index.server.ts`. Do not import runtime code from `tests/` or other folders into plugin entries.
2. **Host Modules Only**: Installed plugins have no `node_modules` at runtime. Source files may import only `react`, `react-native`, `zod`, `@tanstack/react-query`, `@getpaseo/plugin*`, relative plugin files (including type-only imports), and `node:*` built-ins on the server side. Zero third-party npm runtime dependencies. Enforced by `tests/host-modules.test.ts`.
3. **Host-Scoped Settings Registration**: The host-scoped `giteaSettingsDefinition` (`scope: "host"` in `shared/settings.ts`) must be registered via `server.registerSettings(...)` in `index.server.ts`, or clients fail with `does not contribute RPC settings.*.read`. Enforced by `tests/server-entry.test.ts`.
4. **Settings Schema Evolution**: Do not wrap persisted settings schemas in `.catch()`, `.transform()`, or `.pipe()`; unknown or invalid persisted fields must fall back per-field to defaults, and the schema must serialize cleanly via `z.toJSONSchema()`. Enforced by `tests/settings-schema.test.ts`. Only introduce schema migrations for structural breaking changes.
5. **RPC Contract Rules**: Every `*Rpc` contract exported from `shared/contracts.ts` and `shared/workflow-rpc-contracts.ts` must have a handler registered via `server.handle(...)` in `index.server.ts` and a name matching `/^[a-z][a-z0-9._-]*$/`. Enforced by `tests/server-entry.test.ts`.
6. **Official SDK Only / No Headless Cold-Start**: Use only `context.paseo` captured from RPC or lifecycle invocations (`capturePaseo`) or `server.paseo` on `0.22.2+`; never open independent sockets or client connections to the daemon. On Paseo `0.22.2+`, `server.paseo` is pinned as `activePaseo` (and passed to background async step jobs) so short-lived `context.paseo` objects never overwrite it; on `0.22.1`, handlers fall back to `context.paseo`. The background issue poller starts via `gitea.poller.bootstrap` once a client loads the plugin — purely unattended restarts with zero client activity stay dormant by design.
7. **Graceful Capability Degradation**: Cross-plugin delegation (`workflow.step.dispatch`), `agent-harness` routing, and `team-collab` roster sync must degrade safely to static plugin settings, `gt` logins, and `GITEA_TOKEN*` env vars when the host does not expose `paseo.plugins.invoke`. Enforced by `tests/host-capabilities.test.ts`.

## Security, Privacy, and Releases

- **Sanitized Screenshots**: Capture README/marketplace screenshots strictly from `npm run screenshots` (`preview/showcase.ts` fictional Acme Corp data), never from real workspaces, private repos, or personal directories.
- **Credentials**: Gitea tokens resolve from the optional `team-collab` roster, local `gt` (Gitea CLI) logins (`gitea-cli/hosts.yml` + `gt auth status` / `gt auth token` with polluting env vars stripped and `GITEA_CLI_CONFIG_DIR` / timeout budgets enforced), file-only fallback to legacy `tea/config.yml` (no `tea` subprocess), or `GITEA_TOKEN_<HOST>` / HTTPS `GITEA_INSTANCE_URL` (or `GITEA_CLI_HOST`) + `GITEA_TOKEN` / bare `GITEA_TOKEN` environment variables. Never log full tokens, write them into workflow artifacts or evidence, or persist them outside host-managed storage. Token attachment is host-bound: a credential may only be used when the project's host is a known Gitea server (`GITEA_TOKEN_<HOST>`, matching HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST`, a `gt` / `tea` login URL/ssh_host, or an identity with a bound server URL), bare `GITEA_TOKEN` is never sent to unbound hosts, and no token is ever sent over plaintext `http://`. Enforced by `tests/resolver.test.ts` and `tests/identity-bridge.test.ts`.
- **Versioning**: Package version (`package.json`), README version badges (`README.md`, `README.zh-CN.md`), and `vX.Y.Z` Git tags must match (`RELEASING.md`). Do not bump the package version unless preparing a release. Use `npm run release:prepare`; the Paseo Registry pin is verified with `npm run registry:check` and auto-synced via `npm run registry:sync` (`RELEASING.md` §5).

## Pull Request Standards

Align PRs with the upstream Paseo standard (overrides any default `pr` skill template):

- **Title**: English Conventional Commits, `<= 72` chars, `<type>(<scope>): <imperative summary>` (`feat|fix|perf|refactor|test|docs|chore`; lowercase imperative verb, no trailing period, no CJK mixing, no em-dashes, no ad-hoc `[P0 Hotfix]` / `(re-open of #...)` tags). Recommended scopes: `auth`, `poller`, `workflow`, `ui`, `settings`, `ci`, `release`. Optional `[series k/n]` is only for stacked PR series. Enforced by `.github/workflows/pr-title.yml`.
- **Body**: Follow [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) (`Linked issue`, `Type of change`, `Reasoning`, `Goals`, `Non-goals`, `QA`, `Checklist`). Never paste raw `# ...` code comments as top-level headings or dump internal session timelines into the body. Enforced (along with PR title) by `.github/workflows/pr-title.yml`.
- **Scope & QA**: One focused change per PR (avoid oversized multi-topic PRs; follow Paseo's ~3,000 production-line ceiling guideline). Include actual command outputs in `QA` and sanitized preview screenshots for UI changes.
