<img src="../assets/logo.svg" width="64" height="64" alt="Gitea Workflow logo">

# Gitea Workflow: User Guide

Operational reference for configuring and running Gitea Workflow (`@paseo-plugin/gitea-workflow`). For installation and host capability boundaries, see the [README](../README.md).

## 1. Host & Project Configuration

Open **Settings → Plugins → Gitea Workflow**.

### Global Automation & Policies

| Setting                    | Default       | Behavior                                                                                                                                   |
| :------------------------- | :------------ | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                  | `false`       | Master switch for background issue polling across authorized projects.                                                                     |
| `workflowPolicy`           | `direct_pr`   | Default preset when an issue has neither `agent-auto` nor `agent-plan` (`direct_pr`: 0-gate delivery; `grill_plan`: 1-gate plan approval). |
| `maxAutomaticRepairCycles` | `2`           | Maximum same-session automatic repair rounds (`0`–`5`) before delivering a `[WIP]` PR.                                                     |
| `defaultBaseBranch`        | Auto-detected | Fallback source/target branch (`main`, `develop`, etc.) when no per-project override is configured.                                        |
| `pollIntervalSeconds`      | `60`          | Background Gitea issue poll interval (`30` / `60` / `120` / `300`).                                                                        |
| `evidenceRetentionDays`    | `90`          | Retention window (`30`–`365` days) for workflow run artifacts and evidence.                                                                |

### Gitea Identity & Credential Resolution

Gitea Workflow resolves tokens in strict host-bound order:

1. **Team Collab Roster** (optional `team-collab` plugin via `paseo.plugins.invoke` or disk roster): matches `preferIssueAssignee` first when enabled, otherwise uses `giteaIdentityId` / project override.
2. **Local `gt` (Gitea CLI) Logins (with `tea/config.yml` fallback)**: matches Gitea host URL or `ssh_host` from `gitea-cli/hosts.yml` and retrieves tokens via `gt auth status` / `gt auth token` (headless hosts without a keyring can use `gt auth login --credential-store file` or `GITEA_TOKEN_<HOST>`). When `gt` is absent or does not cover a host, falls back read-only to local `tea/config.yml` without spawning `tea`.
3. **Environment Variables**: `GITEA_TOKEN_<HOST>` (host-bound), `GITEA_TOKEN` paired with a matching HTTPS `GITEA_INSTANCE_URL` / `GITEA_CLI_HOST`, or bare `GITEA_TOKEN` (only attached to known Gitea servers over HTTPS).

> Plaintext `http://` endpoints and unbound hosts never receive tokens.

## 2. Trigger Labels & Workflow Presets

Add one of the following labels to a Gitea issue in an authorized repository:

- **`agent-auto` / `agent:auto` (`direct_pr`, 0-gate)**: Claims the issue, creates an isolated worktree, implements the change via TDD, runs workspace verification (`typecheck` / `tsc` / `go vet` / `cargo check`) and read-only independent review, auto-repairs up to `maxAutomaticRepairCycles`, and opens a PR.
- **`agent-plan` / `agent:plan` (`grill_plan`, 1-gate)**: Produces a Grilling decision brief and implementation plan first, pauses for a single human approval in the **Gitea Workflow** panel, then completes coding, quality gates, and PR delivery.

## 3. Unified Workbench Panel

Open the **Gitea Workflow** panel from any workspace (or via Command Center → `Open Gitea Workflow`):

- **DAG Workflow**: Inspect run status (`queued`, `running`, `waiting_approval`, `blocked`, `succeeded`, `failed`, `cancelled`), answer pending agent interaction prompts, approve/deny gate steps, retry failed steps, or cancel/resume runs.
- **Review Cards**: Review verified code diffs, Logic Verification Matrix results, multi-viewport screenshots, Stage 1/Stage 2 review badges, and audit timeline events; approve to finalize the PR or request changes with quick feedback tags.

## 4. Localization (English & 简体中文)

All client panels, command center actions, and host/project settings screens follow the Paseo App language (`en` and `zh-CN`). In the standalone preview sandbox (`npm run preview` or GitHub Pages), append `?lang=zh-CN` to switch to Simplified Chinese.
