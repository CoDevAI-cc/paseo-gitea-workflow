import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GtAuthClient,
  buildSanitizedGtEnv,
  getDefaultGtConfigDirs,
  gtAccountBindsHost,
  parseGtConfigYaml,
  parseGtHostsYaml,
} from "../server/gt-auth.js";

describe("gt-auth helpers & GtAuthClient", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gitea-gt-auth-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("strips env-pollution variables while preserving config directory and PATH", () => {
    const sanitized = buildSanitizedGtEnv({
      PATH: "/opt/homebrew/bin:/usr/bin",
      HOME: "/Users/dev",
      XDG_CONFIG_HOME: "/custom/xdg",
      GITEA_CLI_CONFIG_DIR: "/custom/gt",
      GITEA_TOKEN: "secret",
      GITEA_CLI_HOST: "https://git.corp.local",
      GITEA_INSTANCE_URL: "https://git.corp.local",
      GITEA_INSTANCE_INSECURE: "true",
      GITEA_SERVER_URL: "https://git.corp.local",
      GITHUB_SERVER_URL: "https://github.com",
      GITEA_CLI_USER: "alice",
      GITEA_CLI_REPO: "org/repo",
      GITEA_INSTANCE_SSH_HOST: "ssh.corp.local",
    });

    expect(sanitized.PATH).toBe("/opt/homebrew/bin:/usr/bin");
    expect(sanitized.HOME).toBe("/Users/dev");
    expect(sanitized.XDG_CONFIG_HOME).toBe("/custom/xdg");
    expect(sanitized.GITEA_CLI_CONFIG_DIR).toBe("/custom/gt");
    expect(sanitized.GITEA_TOKEN).toBeUndefined();
    expect(sanitized.GITEA_CLI_HOST).toBeUndefined();
    expect(sanitized.GITEA_INSTANCE_URL).toBeUndefined();
    expect(sanitized.GITEA_INSTANCE_INSECURE).toBeUndefined();
    expect(sanitized.GITEA_SERVER_URL).toBeUndefined();
    expect(sanitized.GITHUB_SERVER_URL).toBeUndefined();
    expect(sanitized.GITEA_CLI_USER).toBeUndefined();
    expect(sanitized.GITEA_CLI_REPO).toBeUndefined();
    expect(sanitized.GITEA_INSTANCE_SSH_HOST).toBeUndefined();
  });

  it("orders config directories with GITEA_CLI_CONFIG_DIR and XDG_CONFIG_HOME ahead of defaults", () => {
    const dirs = getDefaultGtConfigDirs(
      {
        GITEA_CLI_CONFIG_DIR: "/override/gt",
        XDG_CONFIG_HOME: "/override/xdg",
        APPDATA: "/override/appdata",
      },
      "/home/dev",
    );

    expect(dirs).toEqual([
      path.resolve("/override/gt"),
      path.resolve("/override/xdg/gitea-cli"),
      path.resolve("/home/dev/Library/Application Support/gitea-cli"),
      path.resolve("/home/dev/.config/gitea-cli"),
      path.resolve("/override/appdata/gitea-cli"),
    ]);
  });

  it("parses config.yml default_host and hosts.yml with unquoted port/subpath URLs, ssh_host, and ssh_key", () => {
    const config = parseGtConfigYaml(
      'version: "1"\ndefault_host: https://gitea.corp.com:8443/git/\n',
    );
    expect(config.defaultHost).toBe("https://gitea.corp.com:8443/git");

    const sshKeyFile = path.join(tmpDir, "id_ed25519_ops");
    fs.writeFileSync(sshKeyFile, "PRIVATE KEY STUB", "utf8");

    const accounts = parseGtHostsYaml(
      [
        'version: "1"',
        "hosts:",
        "    https://gitea.corp.com:8443/git:",
        "        user: ops",
        "        ssh_host: ssh.gitea.corp.com:2222",
        "        users:",
        "            ops:",
        "                auth_method: token",
        "                credential_store: keyring",
        "                ssh_key: ~/id_ed25519_ops",
        "            bot:",
        "                auth_method: ssh",
        "                credential_store: file",
        '    "https://git.second.example":',
        "        user: alice",
        "        users:",
        "            alice:",
        "                auth_method: token",
        "                credential_store: file",
      ].join("\n"),
      { homeDir: tmpDir },
    );

    expect(accounts).toEqual([
      {
        hostUrl: "https://gitea.corp.com:8443/git",
        hostname: "gitea.corp.com",
        host: "gitea.corp.com:8443",
        user: "ops",
        active: true,
        sshHost: "ssh.gitea.corp.com:2222",
        authMethod: "token",
        credentialStore: "keyring",
        sshKeyPath: sshKeyFile,
      },
      {
        hostUrl: "https://gitea.corp.com:8443/git",
        hostname: "gitea.corp.com",
        host: "gitea.corp.com:8443",
        user: "bot",
        active: false,
        sshHost: "ssh.gitea.corp.com:2222",
        authMethod: "ssh",
        credentialStore: "file",
        sshKeyPath: null,
      },
      {
        hostUrl: "https://git.second.example",
        hostname: "git.second.example",
        host: "git.second.example",
        user: "alice",
        active: true,
        sshHost: null,
        authMethod: "token",
        credentialStore: "file",
        sshKeyPath: null,
      },
    ]);
  });

  it("merges gt auth status JSON with hosts.yml metadata, filters environment rows, and deduplicates concurrent calls", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "config.yml"),
      'version: "1"\ndefault_host: https://git.second.example\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "hosts.yml"),
      [
        'version: "1"',
        "hosts:",
        "    https://git.first.example:",
        "        user: jerry",
        "        ssh_host: git-ssh.first.example:2222",
        "        users:",
        "            jerry:",
        "                auth_method: token",
        "                credential_store: keyring",
        "                ssh_key: ~/id_jerry",
        "            ssh-bot:",
        "                auth_method: ssh",
        "    https://git.second.example:",
        "        user: jerry",
        "        users:",
        "            jerry:",
        "                auth_method: token",
        "                credential_store: file",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(path.join(tmpDir, "id_jerry"), "KEY", "utf8");

    let seenEnv: NodeJS.ProcessEnv | undefined;
    const runGt = vi.fn(async (args: string[], env: NodeJS.ProcessEnv) => {
      seenEnv = env;
      await new Promise((r) => setTimeout(r, 15));
      expect(args[0]).toBe("auth");
      expect(args[1]).toBe("status");
      expect(args).toContain("--no-input");
      expect(args).toContain("--json");
      return {
        ok: true,
        exitCode: 0,
        stdout: JSON.stringify([
          {
            active: true,
            credential_available: false,
            credential_store: "environment",
            error: "GITEA_TOKEN requires GITEA_CLI_HOST",
            host: "",
            method: "token",
            user: "",
          },
          {
            active: true,
            credential_available: true,
            credential_store: "keyring",
            error: null,
            host: "https://git.first.example",
            method: "token",
            user: "jerry",
          },
          {
            active: false,
            credential_available: true,
            credential_store: "",
            error: null,
            host: "https://git.first.example",
            method: "ssh",
            user: "ssh-bot",
          },
          {
            active: true,
            credential_available: true,
            credential_store: "file",
            error: null,
            host: "https://git.second.example",
            method: "token",
            user: "jerry",
          },
        ]),
        stderr: "",
      };
    });

    const client = new GtAuthClient({
      configDirs: [tmpDir],
      homeDir: tmpDir,
      runGt,
      env: {
        PATH: "/usr/bin",
        GITEA_TOKEN: "must-be-stripped",
        GITEA_CLI_HOST: "https://should-be-stripped",
      },
    });

    const [first, second] = await Promise.all([client.listAccounts(), client.listAccounts()]);
    expect(runGt).toHaveBeenCalledTimes(1);
    expect(seenEnv?.GITEA_TOKEN).toBeUndefined();
    expect(seenEnv?.GITEA_CLI_HOST).toBeUndefined();
    expect(first).toEqual(second);

    expect(first.map((a) => a.id)).toEqual([
      "gt:jerry@git.first.example",
      "gt:ssh-bot@git.first.example",
      "gt:jerry@git.second.example",
    ]);

    expect(first[0]).toMatchObject({
      sshHost: "git-ssh.first.example:2222",
      sshKeyPath: path.join(tmpDir, "id_jerry"),
      canFetchToken: true,
      isDefault: false,
    });
    expect(first[1]).toMatchObject({
      authMethod: "ssh",
      canFetchToken: false,
      isDefault: false,
    });
    expect(first[2]).toMatchObject({
      credentialStore: "file",
      canFetchToken: true,
      isDefault: true,
    });
  });

  it("handles empty JSON list, non-zero CLI exits, and malformed JSON gracefully", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "hosts.yml"),
      [
        'version: "1"',
        "hosts:",
        "    https://git.fallback.example:",
        "        user: ops",
        "        ssh_host: ssh.fallback.example",
        "        users:",
        "            ops:",
        "                auth_method: token",
        "                credential_store: keyring",
      ].join("\n"),
      "utf8",
    );

    const emptyClient = new GtAuthClient({
      configDirs: [],
      runGt: async () => ({ ok: true, exitCode: 0, stdout: "[]\n", stderr: "" }),
    });
    expect(await emptyClient.listAccounts()).toEqual([]);

    const failingClient = new GtAuthClient({
      configDirs: [tmpDir],
      runGt: async () => ({ ok: false, exitCode: 1, stdout: "", stderr: "runtime error" }),
    });
    const fallback = await failingClient.listAccounts();
    expect(fallback).toHaveLength(1);
    expect(fallback[0]).toMatchObject({
      id: "gt:ops@git.fallback.example",
      sshHost: "ssh.fallback.example",
      credentialAvailable: false,
      canFetchToken: false,
    });

    const malformedClient = new GtAuthClient({
      configDirs: [],
      runGt: async () => ({ ok: true, exitCode: 0, stdout: "not-json{", stderr: "" }),
    });
    expect(await malformedClient.listAccounts()).toEqual([]);

    const enoentClient = new GtAuthClient({
      configDirs: [],
      runGt: async () => ({ ok: false, exitCode: null, stdout: "", stderr: "ENOENT" }),
    });
    expect(await enoentClient.listAccounts()).toEqual([]);
  });

  it("fetches tokens only on exit 0 over HTTPS and rejects non-zero exits, http://, and control chars", async () => {
    const runGt = vi.fn(async (args: string[]) => {
      if (args.includes("https://git.ok.example")) {
        return { ok: true, exitCode: 0, stdout: "tok_valid_123\n", stderr: "" };
      }
      if (args.includes("https://git.missing.example")) {
        return { ok: false, exitCode: 4, stdout: "should-not-use", stderr: "not logged in" };
      }
      if (args.includes("https://git.err.example")) {
        return { ok: false, exitCode: 1, stdout: "", stderr: "network unreachable" };
      }
      return { ok: true, exitCode: 0, stdout: "tok\nwith-newline", stderr: "" };
    });

    const client = new GtAuthClient({ configDirs: [], runGt });

    expect(await client.fetchToken("https://git.ok.example", "jerry")).toBe("tok_valid_123");
    expect(await client.fetchToken("https://git.missing.example", "nobody")).toBe("");
    expect(await client.fetchToken("https://git.err.example", "jerry")).toBe("");
    expect(await client.fetchToken("https://git.bad.example", "jerry")).toBe("");

    const callsBeforeHttp = runGt.mock.calls.length;
    expect(await client.fetchToken("http://git.plain.example", "jerry")).toBe("");
    expect(runGt).toHaveBeenCalledTimes(callsBeforeHttp);
  });

  it("binds hosts strictly by hostUrl or sshHost and never by username", () => {
    const account = {
      hostUrl: "https://git.other.example:8443",
      sshHost: "ssh.corp.example:2222",
    };

    expect(gtAccountBindsHost(account, "git.other.example")).toBe(true);
    expect(gtAccountBindsHost(account, "git.other.example", "8443")).toBe(true);
    expect(gtAccountBindsHost(account, "ssh.corp.example", "2222")).toBe(true);
    expect(gtAccountBindsHost(account, "ssh.corp.example")).toBe(true);
    expect(gtAccountBindsHost(account, "unrelated.example")).toBe(false);
  });

  it("parses inline empty user objects like alice: {} in hosts.yml", () => {
    const accounts = parseGtHostsYaml(
      [
        'version: "1"',
        "hosts:",
        "    https://git.inline.example:",
        "        user: alice",
        "        users:",
        "            alice: {}",
        '            "bob": {} # trailing comment',
        "            carol:",
        "                auth_method: ssh",
      ].join("\n"),
      { homeDir: tmpDir },
    );

    expect(accounts.map((a) => ({ user: a.user, active: a.active, method: a.authMethod }))).toEqual(
      [
        { user: "alice", active: true, method: "token" },
        { user: "bob", active: false, method: "token" },
        { user: "carol", active: false, method: "ssh" },
      ],
    );
  });

  it("injects GITEA_CLI_CONFIG_DIR matching configDirs into runGt env and scopes multi-dir fetchToken", async () => {
    const dirA = path.join(tmpDir, "cfg-a");
    const dirB = path.join(tmpDir, "cfg-b");
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    fs.writeFileSync(
      path.join(dirA, "hosts.yml"),
      [
        'version: "1"',
        "hosts:",
        "    https://git-a.example:",
        "        user: alice",
        "        users:",
        "            alice: {}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dirB, "hosts.yml"),
      [
        'version: "1"',
        "hosts:",
        "    https://git-b.example:",
        "        user: bob",
        "        users:",
        "            bob: {}",
      ].join("\n"),
      "utf8",
    );

    const seenEnvCalls: Array<{ args: string[]; configDir?: string }> = [];
    const client = new GtAuthClient({
      configDirs: [dirA, dirB],
      env: {},
      runGt: async (args, env) => {
        seenEnvCalls.push({ args, configDir: env.GITEA_CLI_CONFIG_DIR });
        if (args[1] === "status") {
          const host =
            env.GITEA_CLI_CONFIG_DIR === path.resolve(dirA)
              ? "https://git-a.example"
              : "https://git-b.example";
          const user = env.GITEA_CLI_CONFIG_DIR === path.resolve(dirA) ? "alice" : "bob";
          return {
            ok: true,
            exitCode: 0,
            stdout: JSON.stringify([
              {
                active: true,
                credential_available: true,
                credential_store: "keyring",
                host,
                method: "token",
                user,
              },
            ]),
            stderr: "",
          };
        }
        return {
          ok: true,
          exitCode: 0,
          stdout: `tok-${env.GITEA_CLI_CONFIG_DIR === path.resolve(dirA) ? "a" : "b"}\n`,
          stderr: "",
        };
      },
    });

    const accounts = await client.listAccounts();
    expect(accounts.map((a) => a.configDir)).toEqual([path.resolve(dirA), path.resolve(dirB)]);
    expect(seenEnvCalls.map((c) => c.configDir)).toEqual([path.resolve(dirA), path.resolve(dirB)]);

    const tokA = await client.fetchToken("https://git-a.example", "alice");
    const tokB = await client.fetchToken("https://git-b.example", "bob");
    expect(tokA).toBe("tok-a");
    expect(tokB).toBe("tok-b");
    expect(seenEnvCalls[2]?.configDir).toBe(path.resolve(dirA));
    expect(seenEnvCalls[3]?.configDir).toBe(path.resolve(dirB));

    // Explicit configDirs with no files still passes configDirs[0]
    const emptyCustomDir = path.join(tmpDir, "empty-custom");
    let customSeenDir: string | undefined;
    const singleClient = new GtAuthClient({
      configDirs: [emptyCustomDir],
      env: {},
      runGt: async (_args, env) => {
        customSeenDir = env.GITEA_CLI_CONFIG_DIR;
        return { ok: true, exitCode: 0, stdout: "[]", stderr: "" };
      },
    });
    await singleClient.listAccounts();
    expect(customSeenDir).toBe(path.resolve(emptyCustomDir));
  });

  it("enforces command and total timeout budgets and degrades cleanly on hung or killed gt calls", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "hosts.yml"),
      [
        'version: "1"',
        "hosts:",
        "    https://git.timeout.example:",
        "        user: jerry",
        "        users:",
        "            jerry: {}",
      ].join("\n"),
      "utf8",
    );

    const hungClient = new GtAuthClient({
      configDirs: [tmpDir],
      env: {},
      commandTimeoutMs: 40,
      totalBudgetMs: 60,
      runGt: () => new Promise(() => {}),
    });

    const start = Date.now();
    const accounts = await hungClient.listAccounts();
    const listElapsed = Date.now() - start;
    expect(listElapsed).toBeLessThan(500);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      id: "gt:jerry@git.timeout.example",
      credentialAvailable: false,
      canFetchToken: false,
    });

    const tokStart = Date.now();
    const token = await hungClient.fetchToken("https://git.timeout.example", "jerry");
    expect(Date.now() - tokStart).toBeLessThan(500);
    expect(token).toBe("");

    // Pre-exhausted budget must not spawn runGt at all
    const neverCalled = vi.fn();
    const exhaustedClient = new GtAuthClient({
      configDirs: [],
      env: {},
      runGt: neverCalled,
    });
    expect(
      await exhaustedClient.fetchToken("https://git.ok.example", "jerry", {
        budgetDeadlineMs: Date.now() - 10,
      }),
    ).toBe("");
    expect(neverCalled).not.toHaveBeenCalled();

    // Rejected ETIMEDOUT / killed error degrades without throwing
    const killedClient = new GtAuthClient({
      configDirs: [],
      env: {},
      runGt: async () => {
        const err = Object.assign(new Error("Command failed"), {
          killed: true,
          code: "ETIMEDOUT",
        });
        throw err;
      },
    });
    expect(await killedClient.listAccounts()).toEqual([]);
    expect(await killedClient.fetchToken("https://git.ok.example", "jerry")).toBe("");
  });

  it("rejects uppercase HTTP://, invalid URLs, and flag-shaped usernames without invoking gt", async () => {
    const runGt = vi.fn();
    const client = new GtAuthClient({ configDirs: [], env: {}, runGt });

    expect(await client.fetchToken("HTTP://git.plain.example", "jerry")).toBe("");
    expect(await client.fetchToken("Http://git.plain.example:8080", "jerry")).toBe("");
    expect(await client.fetchToken("not-a-url", "jerry")).toBe("");
    expect(await client.fetchToken("ftp://git.example", "jerry")).toBe("");
    expect(await client.fetchToken("https://git.ok.example", "--sudo")).toBe("");
    expect(await client.fetchToken("https://git.ok.example", "alice bob")).toBe("");
    expect(runGt).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent in-flight fetchToken calls for the same host and user", async () => {
    const runGt = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true, exitCode: 0, stdout: "tok_deduped_999\n", stderr: "" };
    });
    const client = new GtAuthClient({ configDirs: [], env: {}, runGt });

    const [t1, t2] = await Promise.all([
      client.fetchToken("https://git.ok.example", "jerry"),
      client.fetchToken("https://git.ok.example/", "jerry"),
    ]);
    expect(t1).toBe("tok_deduped_999");
    expect(t2).toBe("tok_deduped_999");
    expect(runGt).toHaveBeenCalledTimes(1);
  });
});
