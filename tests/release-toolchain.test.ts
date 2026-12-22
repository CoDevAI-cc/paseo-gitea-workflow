// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface PrepareReleaseModule {
  git: (
    args: string[],
    options?: Record<string, unknown>,
    exec?: (file: string, args: string[], options?: Record<string, unknown>) => unknown,
  ) => string;
}

interface FetchLikeResponse {
  status: number;
  ok: boolean;
  json: () => Promise<unknown>;
}

interface RegistryPinCheckDeps {
  readPkg?: () => { version: string };
  git?: (args: string[]) => string;
  fetchFn?: (url: string, init?: Record<string, unknown>) => Promise<FetchLikeResponse>;
  log?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

interface RegistryPinCheckModule {
  EXIT_PIN_LAG: number;
  runRegistryPinCheck: (deps?: RegistryPinCheckDeps) => Promise<number>;
}

async function loadPrepareRelease(): Promise<PrepareReleaseModule> {
  const url = pathToFileURL(path.join(pluginRoot, "scripts/prepare-release.mjs")).href;
  return (await import(url)) as PrepareReleaseModule;
}

async function loadRegistryPinCheck(): Promise<RegistryPinCheckModule> {
  const url = pathToFileURL(path.join(pluginRoot, "scripts/registry-pin-check.mjs")).href;
  return (await import(url)) as RegistryPinCheckModule;
}

function makeDeps(overrides: RegistryPinCheckDeps = {}) {
  const logs: string[] = [];
  const errors: string[] = [];
  const tagCommit = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const deps: RegistryPinCheckDeps = {
    readPkg: () => ({ version: "0.12.1" }),
    git: (args: string[]) => {
      if (args[0] === "ls-remote") {
        return `${tagCommit}\trefs/tags/v0.12.1^{}`;
      }
      if (args[0] === "remote" && args[1] === "get-url") {
        return "git@github.com:CoDevAI-cc/paseo-gitea-workflow.git";
      }
      throw new Error(`unexpected git args: ${args.join(" ")}`);
    },
    fetchFn: async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        updatedAt: "2026-12-22T00:00:00Z",
        artifact: {
          kind: "git",
          remote: "https://github.com/CoDevAI-cc/paseo-gitea-workflow",
          commit: tagCommit,
        },
      }),
    }),
    log: (...args: unknown[]) => logs.push(args.map(String).join(" ")),
    error: (...args: unknown[]) => errors.push(args.map(String).join(" ")),
    ...overrides,
  };
  return { deps, logs, errors, tagCommit };
}

function extractReleaseSyncStepRunBlock(workflowYaml: string): string {
  const lines = workflowYaml.split(/\r?\n/);
  const stepHeader = "- name: Sync Paseo Registry bump PR (or check pin)";
  const stepIndex = lines.findIndex((line) => line.trim() === stepHeader);
  expect(stepIndex, `missing workflow step: ${stepHeader}`).toBeGreaterThanOrEqual(0);

  const stepIndent = lines[stepIndex]!.search(/\S/);
  let runIndex = -1;
  let runIndent = -1;
  for (let i = stepIndex + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    const indent = line.search(/\S/);
    if (indent <= stepIndent) break;
    if (line.trim() === "run: |") {
      runIndex = i;
      runIndent = indent;
      break;
    }
  }
  expect(runIndex, "missing run: | block in registry sync step").toBeGreaterThanOrEqual(0);

  const bodyLines: string[] = [];
  let contentIndent: number | null = null;
  for (let i = runIndex + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) {
      bodyLines.push("");
      continue;
    }
    const indent = line.search(/\S/);
    if (indent <= runIndent) break;
    if (contentIndent === null) contentIndent = indent;
    bodyLines.push(line.slice(contentIndent));
  }

  return bodyLines.join("\n").trimEnd();
}

describe("prepare-release.mjs", () => {
  it("returns empty string when exec returns null for stdio: inherit", async () => {
    const { git } = await loadPrepareRelease();
    const result = git(["push", "origin", "main", "v0.12.1"], { stdio: "inherit" }, () => null);
    expect(result).toBe("");
  });

  it("trims string output returned by exec", async () => {
    const { git } = await loadPrepareRelease();
    const result = git(["status"], {}, () => "  main \n");
    expect(result).toBe("main");
  });

  it("handles real git invocation with stdio: inherit without throwing TypeError", async () => {
    const { git } = await loadPrepareRelease();
    const result = git(["rev-parse", "--is-inside-work-tree"], { stdio: "inherit" });
    expect(result).toBe("");
  });
});

describe("registry-pin-check.mjs", () => {
  it("exports EXIT_PIN_LAG as 2", async () => {
    const { EXIT_PIN_LAG } = await loadRegistryPinCheck();
    expect(EXIT_PIN_LAG).toBe(2);
  });

  it("returns 0 when commit and normalized remote match", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, logs, errors } = makeDeps();
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(logs.some((line) => line.includes("OK: registry pin matches v0.12.1"))).toBe(true);
  });

  it("returns EXIT_PIN_LAG (2) when registry pin lags behind tag", async () => {
    const { EXIT_PIN_LAG, runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      fetchFn: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          updatedAt: "2026-12-21T00:00:00Z",
          artifact: {
            kind: "git",
            remote: "https://github.com/CoDevAI-cc/paseo-gitea-workflow",
            commit: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          },
        }),
      }),
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(EXIT_PIN_LAG);
    expect(errors.join("\n")).toContain("registry pin");
    expect(errors.join("\n")).toContain("npm run registry:sync -- --tag v0.12.1");
  });

  it("returns 1 when tag is missing on origin", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      git: () => "",
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("not pushed to origin");
  });

  it("returns 1 with not-registered message on HTTP 404", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      fetchFn: async () => ({
        status: 404,
        ok: false,
        json: async () => ({}),
      }),
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    const output = errors.join("\n");
    expect(output).toContain("not registered");
    expect(output).not.toContain("cannot reach registry");
  });

  it("returns 1 with HTTP 500 message instead of network error", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      fetchFn: async () => ({
        status: 500,
        ok: false,
        json: async () => ({}),
      }),
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    const output = errors.join("\n");
    expect(output).toContain("HTTP 500");
    expect(output).not.toContain("cannot reach registry");
  });

  it("returns 1 when fetch throws a network error", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      fetchFn: async () => {
        throw new Error("ECONNRESET");
      },
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("cannot reach registry");
  });

  it("returns 1 on invalid JSON without misreporting network error", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      fetchFn: async () => ({
        status: 200,
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      }),
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    const output = errors.join("\n");
    expect(output).toContain("invalid JSON");
    expect(output).not.toContain("cannot reach registry");
  });

  it("returns 1 when artifact.commit is missing", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      fetchFn: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          updatedAt: "2026-12-22T00:00:00Z",
          artifact: {
            kind: "git",
            remote: "https://github.com/CoDevAI-cc/paseo-gitea-workflow",
          },
        }),
      }),
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("no artifact.commit");
  });

  it("returns 1 when remote URL does not match origin", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors, tagCommit } = makeDeps({
      fetchFn: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          updatedAt: "2026-12-22T00:00:00Z",
          artifact: {
            kind: "git",
            remote: "https://github.com/other-org/other-repo",
            commit: tagCommit,
          },
        }),
      }),
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    const output = errors.join("\n");
    expect(output).toContain("registry pins");
    expect(output).toContain("but origin is");
  });

  it("returns 1 when git command fails", async () => {
    const { runRegistryPinCheck } = await loadRegistryPinCheck();
    const { deps, errors } = makeDeps({
      git: () => {
        const err = Object.assign(new Error("Command failed"), {
          stderr: Buffer.from("fatal: repository not found\n"),
        });
        throw err;
      },
    });
    const code = await runRegistryPinCheck(deps);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("git ls-remote");
    expect(errors.join("\n")).toContain("fatal: repository not found");
  });
});

describe(".github/workflows/release.yml registry sync guard", () => {
  it("keeps the ::warning:: fallback, passes bash -n, and exits 0 when npm commands fail", () => {
    const workflowPath = path.join(pluginRoot, ".github/workflows/release.yml");
    const workflow = readFileSync(workflowPath, "utf8");
    const script = extractReleaseSyncStepRunBlock(workflow);

    expect(script).toMatch(/npm run registry:sync[^\n]*\|\|\s*echo\s+"::warning::/);
    expect(script).toMatch(/npm run registry:check[^\n]*\|\|\s*echo\s+"::warning::/);

    execFileSync("bash", ["-n"], { input: script, encoding: "utf8" });

    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "gitea-release-guard-"));
    try {
      const npmShimPath = path.join(tmpDir, "npm");
      writeFileSync(
        npmShimPath,
        [
          "#!/usr/bin/env bash",
          'if [[ "${1:-}" == "run" && "${2:-}" == "registry:sync" ]]; then',
          '  echo "simulated registry:sync failure" >&2',
          "  exit 1",
          "fi",
          'if [[ "${1:-}" == "run" && "${2:-}" == "registry:check" ]]; then',
          '  echo "simulated registry:check lag" >&2',
          "  exit 2",
          "fi",
          "exit 99",
          "",
        ].join("\n"),
        "utf8",
      );
      chmodSync(npmShimPath, 0o755);

      const syncRun = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${tmpDir}${path.delimiter}${process.env.PATH ?? ""}`,
          REGISTRY_PR_TOKEN: "ghp_fake_token_for_test",
          GITHUB_REF_NAME: "v0.12.1",
          GITHUB_SHA: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        },
      });
      expect(syncRun.status).toBe(0);
      expect(syncRun.stdout).toContain("::warning::");
      expect(syncRun.stdout).toContain("v0.12.1");
      expect(syncRun.stderr).toContain("simulated registry:sync failure");

      const checkRun = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${tmpDir}${path.delimiter}${process.env.PATH ?? ""}`,
          REGISTRY_PR_TOKEN: "",
          GITHUB_REF_NAME: "v0.12.1",
          GITHUB_SHA: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        },
      });
      expect(checkRun.status).toBe(0);
      expect(checkRun.stdout).toContain("::warning::");
      expect(checkRun.stdout).toContain("v0.12.1");
      expect(checkRun.stderr).toContain("simulated registry:check lag");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
