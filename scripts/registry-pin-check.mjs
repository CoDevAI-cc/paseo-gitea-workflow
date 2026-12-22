#!/usr/bin/env node
// Compares package.json version, the pushed vX.Y.Z tag, and the Paseo Registry pin.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REGISTRY_ORIGIN = "https://plugins.paseo.sh";
const REGISTRY_PLUGIN_ID = "codevai-cc/gitea-workflow";

export const EXIT_PIN_LAG = 2;

class CheckFailure extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

function fail(message, exitCode = 1) {
  throw new CheckFailure(message, exitCode);
}

function defaultReadPkg() {
  return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
}

function defaultGit(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function normalizeRemote(url) {
  return url
    .replace(/^git@([^:]+):/, "https://$1/")
    .replace(/\.git$/, "")
    .toLowerCase();
}

function short(sha) {
  return sha.slice(0, 7);
}

export async function runRegistryPinCheck(deps = {}) {
  const {
    readPkg = defaultReadPkg,
    git = defaultGit,
    fetchFn = fetch,
    log = console.log,
    error = console.error,
  } = deps;

  const runGit = (args) => {
    try {
      return git(args);
    } catch (err) {
      if (err instanceof CheckFailure) throw err;
      const detail =
        err && typeof err === "object" && "stderr" in err && err.stderr
          ? err.stderr.toString().trim()
          : err instanceof Error
            ? err.message
            : String(err);
      return fail(`git ${args.join(" ")} failed: ${detail}`);
    }
  };

  try {
    const pkg = readPkg();
    const tag = `v${pkg.version}`;

    const tagRefs = new Map(
      runGit(["ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`])
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [sha, ref] = line.split("\t");
          return [ref, sha];
        }),
    );
    const tagCommit = tagRefs.get(`refs/tags/${tag}^{}`) ?? tagRefs.get(`refs/tags/${tag}`);
    if (!tagCommit) fail(`tag ${tag} is not pushed to origin (run: git push origin ${tag})`);

    let res;
    try {
      res = await fetchFn(`${REGISTRY_ORIGIN}/plugins/${REGISTRY_PLUGIN_ID}.json`, {
        signal: AbortSignal.timeout(15000),
        headers: { accept: "application/json" },
      });
    } catch (err) {
      fail(
        `cannot reach registry ${REGISTRY_ORIGIN}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (res.status === 404) {
      fail(
        `${REGISTRY_PLUGIN_ID} is not registered yet. Submit plugins/${REGISTRY_PLUGIN_ID}.json to getpaseo/plugins first, then re-run (RELEASING.md §5)`,
      );
    }
    if (!res.ok) {
      fail(`registry returned HTTP ${res.status} for ${REGISTRY_PLUGIN_ID}`);
    }

    let registry;
    try {
      registry = await res.json();
    } catch (err) {
      fail(
        `invalid JSON from registry ${REGISTRY_ORIGIN}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const pinned = registry?.artifact?.commit;
    if (typeof pinned !== "string" || !pinned) {
      fail(`registry entry has no artifact.commit (got ${JSON.stringify(registry?.artifact)})`);
    }

    log(`package.json   ${pkg.version}`);
    log(`${tag.padEnd(14)} ${short(tagCommit)}  (origin)`);
    log(
      `${"registry".padEnd(14)} ${short(pinned)}  (kind=${registry.artifact.kind}, updated ${registry.updatedAt})`,
    );

    const origin = normalizeRemote(runGit(["remote", "get-url", "origin"]));
    const pinnedRemote = normalizeRemote(registry.artifact.remote ?? "");
    if (pinnedRemote && pinnedRemote !== origin) {
      fail(`registry pins ${registry.artifact.remote} but origin is ${origin}`);
    }

    if (pinned !== tagCommit) {
      fail(
        `registry pin ${short(pinned)} does not match ${tag} ${short(tagCommit)}; run 'npm run registry:sync -- --tag ${tag}' or request a re-pin in getpaseo/plugins with ref ${tag} (RELEASING.md §5)`,
        EXIT_PIN_LAG,
      );
    }

    log(`OK: registry pin matches ${tag}`);
    return 0;
  } catch (err) {
    if (err instanceof CheckFailure) {
      error(`registry:check: ${err.message}`);
      return err.exitCode;
    }
    throw err;
  }
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const selfPath = fileURLToPath(import.meta.url);
  try {
    return realpathSync(process.argv[1]) === realpathSync(selfPath);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(selfPath);
  }
}

if (isDirectRun()) {
  const code = await runRegistryPinCheck();
  if (code !== 0) process.exit(code);
}
