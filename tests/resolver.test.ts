import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ProjectGiteaResolver } from "../server/resolver.js";
import { GiteaClientPool } from "../server/client-pool.js";
import type { GtExecResult } from "../server/gt-auth.js";

function makeStubRunGt(options: {
  accounts?: Array<{
    active?: boolean;
    credential_available?: boolean;
    credential_store?: string;
    error?: string | null;
    host: string;
    method?: string;
    user: string;
  }>;
  tokens?: Record<string, GtExecResult>;
}) {
  return async (args: string[]): Promise<GtExecResult> => {
    if (args[0] === "auth" && args[1] === "status") {
      return {
        ok: true,
        exitCode: 0,
        stdout: JSON.stringify(
          (options.accounts ?? []).map((item) => ({
            active: item.active ?? true,
            credential_available: item.credential_available ?? true,
            credential_store: item.credential_store ?? "keyring",
            error: item.error ?? null,
            host: item.host,
            method: item.method ?? "token",
            user: item.user,
          })),
        ),
        stderr: "",
      };
    }
    if (args[0] === "auth" && args[1] === "token") {
      const hostIdx = args.indexOf("--host");
      const userIdx = args.indexOf("--user");
      const key = `${args[hostIdx + 1]}::${args[userIdx + 1]}`;
      return (
        options.tokens?.[key] ?? {
          ok: false,
          exitCode: 4,
          stdout: "",
          stderr: "not logged in",
        }
      );
    }
    return { ok: false, exitCode: 2, stdout: "", stderr: "unexpected command" };
  };
}

function withTempGtConfig(
  files: { configYml?: string; hostsYml?: string },
  fn: (dir: string) => Promise<void>,
) {
  return async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gitea-resolver-gt-"));
    try {
      if (files.configYml) {
        writeFileSync(path.join(dir, "config.yml"), files.configYml, "utf8");
      }
      if (files.hostsYml) {
        writeFileSync(path.join(dir, "hosts.yml"), files.hostsYml, "utf8");
      }
      await fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

describe("ProjectGiteaResolver & GiteaClientPool", () => {
  it("resolves project with gt account matching URL host", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      env: {},
      resolveGitRemote: async () => "git@gitea.corp.com:frontend/web-app.git",
      runGt: makeStubRunGt({
        accounts: [{ host: "https://gitea.corp.com:8443", user: "corp-login" }],
        tokens: {
          "https://gitea.corp.com:8443::corp-login": {
            ok: true,
            exitCode: 0,
            stdout: "gt-secret-token\n",
            stderr: "",
          },
        },
      }),
      resolveSshHost: async (h) => h,
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-123",
      projectRootPath: "/path/to/project",
      projectDisplayName: "My Web App",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.host).toBe("gitea.corp.com");
    expect(resolved?.baseUrl).toBe("https://gitea.corp.com:8443");
    expect(resolved?.token).toBe("gt-secret-token");
    expect(resolved?.repoOwner).toBe("frontend");
    expect(resolved?.repoName).toBe("web-app");
    expect(resolved?.authSource).toBe("gt");
  });

  it("resolves SSH alias via resolveSshHost to true network hostname", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      env: {},
      resolveGitRemote: async () => "git@my-alias:infra/gateway.git",
      resolveSshHost: async (host) => {
        if (host === "my-alias") return "real-gitea.internal";
        return host;
      },
      runGt: makeStubRunGt({
        accounts: [{ host: "https://real-gitea.internal", user: "ops" }],
        tokens: {
          "https://real-gitea.internal::ops": {
            ok: true,
            exitCode: 0,
            stdout: "alias-token-789\n",
            stderr: "",
          },
        },
      }),
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-ssh-alias",
      projectRootPath: "/path/to/gateway",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.host).toBe("real-gitea.internal");
    expect(resolved?.baseUrl).toBe("https://real-gitea.internal");
    expect(resolved?.token).toBe("alias-token-789");
    expect(resolved?.repoOwner).toBe("infra");
    expect(resolved?.repoName).toBe("gateway");
    expect(resolved?.authSource).toBe("gt");
  });

  it(
    "resolves project when gt hosts.yml ssh_host includes port",
    withTempGtConfig(
      {
        hostsYml: [
          'version: "1"',
          "hosts:",
          "    https://git.codevai.cc:",
          "        user: luna_ai",
          "        ssh_host: data.birman-blenny.ts.net:222",
          "        users:",
          "            luna_ai:",
          "                auth_method: token",
          "                credential_store: keyring",
        ].join("\n"),
      },
      async (dir) => {
        const resolver = new ProjectGiteaResolver({
          gtConfigDirs: [dir],
          teaConfigPaths: [],
          env: {},
          resolveGitRemote: async () =>
            "ssh://git@data.birman-blenny.ts.net:222/CoDevAI/codevai-hub.git",
          runGt: makeStubRunGt({
            accounts: [{ host: "https://git.codevai.cc", user: "luna_ai" }],
            tokens: {
              "https://git.codevai.cc::luna_ai": {
                ok: true,
                exitCode: 0,
                stdout: "gt-ssh-port-token\n",
                stderr: "",
              },
            },
          }),
          resolveSshHost: async (h) => h,
        });

        const resolved = await resolver.resolveProject({
          projectId: "proj-codevai-hub",
          projectRootPath: "/path/to/codevai-hub",
          projectDisplayName: "codevai-hub",
        });

        expect(resolved).not.toBeNull();
        expect(resolved?.host).toBe("data.birman-blenny.ts.net");
        expect(resolved?.baseUrl).toBe("https://git.codevai.cc");
        expect(resolved?.token).toBe("gt-ssh-port-token");
        expect(resolved?.repoOwner).toBe("CoDevAI");
        expect(resolved?.repoName).toBe("codevai-hub");
        expect(resolved?.authSource).toBe("gt");
      },
    ),
  );

  it("falls back to anonymous when gt auth token exits non-zero", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      env: {},
      resolveGitRemote: async () => "git@my-gitea.org:org/repo.git",
      runGt: makeStubRunGt({
        accounts: [{ host: "https://my-gitea.org", user: "jerry" }],
        tokens: {
          "https://my-gitea.org::jerry": {
            ok: false,
            exitCode: 4,
            stdout: "",
            stderr: "credential unavailable",
          },
        },
      }),
      resolveSshHost: async (h) => h,
    });

    const resolved = await resolver.resolveProject({
      projectId: "zero-conf-project",
      projectRootPath: "/path/to/repo",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.baseUrl).toBe("https://my-gitea.org");
    expect(resolved?.token).toBe("");
    expect(resolved?.authSource).toBe("anonymous");
  });

  it("resolves project via HTTP probe but never attaches a token over http://", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "git@internal-git.local:backend/service.git",
      runGt: makeStubRunGt({ accounts: [] }),
      resolveSshHost: async (h) => h,
      probeUrl: async (url) => url.includes(":3000"),
      env: {
        GITEA_TOKEN_INTERNAL_GIT_LOCAL: "env-token-456",
      },
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-456",
      projectRootPath: "/path/to/service",
      projectDisplayName: "Backend Service",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.host).toBe("internal-git.local");
    expect(resolved?.baseUrl).toBe("http://internal-git.local:3000");
    // The probed base URL is plaintext HTTP: no credential may be attached.
    expect(resolved?.token).toBe("");
    expect(resolved?.repoOwner).toBe("backend");
    expect(resolved?.repoName).toBe("service");
    expect(resolved?.authSource).toBe("anonymous");
  });

  it("does not send a bare GITEA_TOKEN to an unknown HTTPS host", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://bitbucket.org/acme/app.git",
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN: "generic-secret",
      },
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-bb",
      projectRootPath: "/path/to/app",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.host).toBe("bitbucket.org");
    expect(resolved?.token).toBe("");
    expect(resolved?.authSource).toBe("anonymous");
  });

  it("attaches a host-scoped GITEA_TOKEN_<HOST> to a matching HTTPS origin", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://gitea.corp.com:8443/acme/app.git",
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN_GITEA_CORP_COM: "scoped-token-123",
        GITEA_TOKEN: "generic-secret",
      },
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-scoped",
      projectRootPath: "/path/to/app",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.baseUrl).toBe("https://gitea.corp.com:8443");
    expect(resolved?.token).toBe("scoped-token-123");
    expect(resolved?.authSource).toBe("env");
  });

  it("ignores a gt account matched only by username and does not attach its token", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      env: {},
      resolveGitRemote: async () => "git@internal-git.local:backend/service.git",
      runGt: makeStubRunGt({
        accounts: [{ host: "https://gitea.other.example", user: "internal-git.local" }],
        tokens: {
          "https://gitea.other.example::internal-git.local": {
            ok: true,
            exitCode: 0,
            stdout: "unrelated-token\n",
            stderr: "",
          },
        },
      }),
      resolveSshHost: async (h) => h,
      probeUrl: async (url) => url.startsWith("https://internal-git.local"),
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-name-only",
      projectRootPath: "/path/to/service",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.token).toBe("");
    expect(resolved?.authSource).toBe("anonymous");
  });

  it("attaches a bare GITEA_TOKEN only when the host is known to be Gitea via a gt account URL", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://gitea.known.example/acme/app.git",
      runGt: makeStubRunGt({
        accounts: [
          {
            host: "https://gitea.known.example",
            user: "known-login",
            credential_available: false,
          },
        ],
      }),
      env: {
        GITEA_TOKEN: "generic-secret",
      },
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-known",
      projectRootPath: "/path/to/app",
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.token).toBe("generic-secret");
    expect(resolved?.authSource).toBe("env");
  });

  it("skips non-gitea hosts like github.com", async () => {
    const resolver = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      env: {},
      resolveGitRemote: async () => "git@github.com:facebook/react.git",
      runGt: makeStubRunGt({ accounts: [] }),
    });

    const resolved = await resolver.resolveProject({
      projectId: "proj-gh",
      projectRootPath: "/path/to/react",
    });

    expect(resolved).toBeNull();
  });

  it("falls back to local tea/config.yml when gt is ENOENT, prefers gt when both exist, and refuses http:// tea tokens", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gitea-resolver-tea-fallback-"));
    try {
      const teaPath = path.join(dir, "tea-config.yml");
      writeFileSync(
        teaPath,
        [
          "logins:",
          "  - name: corp-tea",
          "    url: https://git.legacy.example",
          "    ssh_host: git.legacy.example",
          "    user: jerry",
          "    token: tea-fallback-token",
          "    default: true",
          "  - name: plain-http",
          "    url: http://git.plain.example",
          "    ssh_host: git.plain.example",
          "    token: must-not-attach",
        ].join("\n"),
        "utf8",
      );

      // (a) gt ENOENT -> falls back to tea/config.yml
      const fallbackResolver = new ProjectGiteaResolver({
        gtConfigDirs: [],
        teaConfigPaths: [teaPath],
        env: {},
        resolveGitRemote: async () => "git@git.legacy.example:org/app.git",
        resolveSshHost: async (h) => h,
        runGt: async () => ({ ok: false, exitCode: null, stdout: "", stderr: "ENOENT" }),
      });
      const fallbackResolved = await fallbackResolver.resolveProject({
        projectId: "proj-tea-fallback",
        projectRootPath: "/repo",
      });
      expect(fallbackResolved).toMatchObject({
        baseUrl: "https://git.legacy.example",
        token: "tea-fallback-token",
        authSource: "tea",
      });

      // Plaintext http:// tea login never attaches token
      const httpResolver = new ProjectGiteaResolver({
        gtConfigDirs: [],
        teaConfigPaths: [teaPath],
        env: {},
        resolveGitRemote: async () => "git@git.plain.example:org/app.git",
        resolveSshHost: async (h) => h,
        runGt: async () => ({ ok: false, exitCode: null, stdout: "", stderr: "ENOENT" }),
      });
      const httpResolved = await httpResolver.resolveProject({
        projectId: "proj-tea-http",
        projectRootPath: "/repo",
      });
      expect(httpResolved?.token).toBe("");
      expect(httpResolved?.authSource).toBe("anonymous");

      // (b) Both gt and tea present -> gt takes precedence
      const bothResolver = new ProjectGiteaResolver({
        gtConfigDirs: [],
        teaConfigPaths: [teaPath],
        env: {},
        resolveGitRemote: async () => "git@git.legacy.example:org/app.git",
        resolveSshHost: async (h) => h,
        runGt: makeStubRunGt({
          accounts: [{ host: "https://git.legacy.example", user: "jerry" }],
          tokens: {
            "https://git.legacy.example::jerry": {
              ok: true,
              exitCode: 0,
              stdout: "gt-preferred-token\n",
              stderr: "",
            },
          },
        }),
      });
      const bothResolved = await bothResolver.resolveProject({
        projectId: "proj-both",
        projectRootPath: "/repo",
      });
      expect(bothResolved).toMatchObject({
        baseUrl: "https://git.legacy.example",
        token: "gt-preferred-token",
        authSource: "gt",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports gt v2 GITEA_TOKEN with matching HTTPS GITEA_INSTANCE_URL or GITEA_CLI_HOST and blocks mismatches or http://", async () => {
    // (a) GITEA_INSTANCE_URL matches host/port
    const matchingInstance = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://git.v2.example:8443/org/app.git",
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN: "v2-env-token",
        GITEA_INSTANCE_URL: "https://git.v2.example:8443",
      },
    });
    const matchedRes = await matchingInstance.resolveProject({
      projectId: "proj-v2-match",
      projectRootPath: "/repo",
    });
    expect(matchedRes).toMatchObject({
      baseUrl: "https://git.v2.example:8443",
      token: "v2-env-token",
      authSource: "env",
    });

    // GITEA_CLI_HOST matches SSH remote hostname
    const matchingCliHost = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "git@git.v2.example:org/app.git",
      resolveSshHost: async (h) => h,
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN: "v2-cli-host-token",
        GITEA_CLI_HOST: "https://git.v2.example",
      },
    });
    const cliHostRes = await matchingCliHost.resolveProject({
      projectId: "proj-v2-cli-host",
      projectRootPath: "/repo",
    });
    expect(cliHostRes).toMatchObject({
      baseUrl: "https://git.v2.example",
      token: "v2-cli-host-token",
      authSource: "env",
    });

    // (b) Mismatched host or port does not leak GITEA_TOKEN
    const mismatchedHost = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://other.example/org/app.git",
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN: "v2-env-token",
        GITEA_INSTANCE_URL: "https://git.v2.example",
      },
    });
    const mismatchRes = await mismatchedHost.resolveProject({
      projectId: "proj-v2-mismatch",
      projectRootPath: "/repo",
    });
    expect(mismatchRes?.token).toBe("");
    expect(mismatchRes?.authSource).toBe("anonymous");

    const mismatchedPort = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://git.v2.example/org/app.git",
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN: "v2-env-token",
        GITEA_INSTANCE_URL: "https://git.v2.example:8443",
      },
    });
    const mismatchPortRes = await mismatchedPort.resolveProject({
      projectId: "proj-v2-mismatch-port",
      projectRootPath: "/repo",
    });
    expect(mismatchPortRes?.token).toBe("");
    expect(mismatchPortRes?.authSource).toBe("anonymous");

    // (c) Plaintext http:// GITEA_INSTANCE_URL is refused
    const httpEnv = new ProjectGiteaResolver({
      gtConfigDirs: [],
      teaConfigPaths: [],
      resolveGitRemote: async () => "https://git.v2.example/org/app.git",
      runGt: makeStubRunGt({ accounts: [] }),
      env: {
        GITEA_TOKEN: "v2-env-token",
        GITEA_INSTANCE_URL: "http://git.v2.example",
      },
    });
    const httpRes = await httpEnv.resolveProject({
      projectId: "proj-v2-http",
      projectRootPath: "/repo",
    });
    expect(httpRes?.token).toBe("");
    expect(httpRes?.authSource).toBe("anonymous");
  });

  it("GiteaClientPool manages and reuses clients", () => {
    const pool = new GiteaClientPool();
    const config = {
      giteaUrl: "http://gitea.local",
      giteaToken: "tok",
      repoOwner: "org",
      repoName: "repo",
    };

    const client1 = pool.getClient(config);
    const client2 = pool.getClient(config);
    expect(client1).toBe(client2);

    const client3 = pool.getClient({ ...config, repoName: "other-repo" });
    expect(client1).not.toBe(client3);
  });
});
