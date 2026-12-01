import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import {
  parseGitRemoteLocation,
  parseGitHubRemoteIdentity,
  type GitRemoteLocation,
  type GitHubRemoteIdentity,
} from "./git-remote.js";
import type { ResolvedProjectGitea } from "../shared/types.js";
import {
  toActiveGiteaIdentity,
  type GiteaIdentityBridge,
  type ResolvedGiteaIdentityRecord,
} from "./identity-bridge.js";

const execFileAsync = promisify(execFile);

export interface ProjectGiteaResolverOptions {
  resolveGitRemote?: (cwd: string) => Promise<string | null>;
  runTea?: (args: string[]) => Promise<{ stdout: string; stderr: string }>;
  resolveSshHost?: (host: string) => Promise<string | null>;
  probeUrl?: (url: string) => Promise<boolean>;
  readTeaConfig?: () => TeaLoginEntry[];
  env?: Record<string, string | undefined>;
  identityBridge?: GiteaIdentityBridge;
}

export interface ResolveProjectOptions {
  preferredIdentityId?: string;
  paseo?: unknown;
}

export function buildResolveProjectOptions(params: {
  settings?: { getGiteaIdentityId?: (projectId: string) => string | undefined };
  projectId: string;
  paseo?: unknown;
  identityBridge?: GiteaIdentityBridge;
}): ResolveProjectOptions | undefined {
  const preferredIdentityId =
    typeof params.settings?.getGiteaIdentityId === "function"
      ? params.settings.getGiteaIdentityId(params.projectId)
      : undefined;
  if (
    preferredIdentityId !== undefined ||
    params.paseo !== undefined ||
    params.identityBridge !== undefined
  ) {
    return { preferredIdentityId, paseo: params.paseo };
  }
  return undefined;
}

interface TeaLoginEntry {
  name?: string;
  url?: string;
  ssh_host?: string;
  token?: string;
}

export class ProjectGiteaResolver {
  private readonly resolveGitRemote: (cwd: string) => Promise<string | null>;
  private readonly runTea: (args: string[]) => Promise<{ stdout: string; stderr: string }>;
  private readonly resolveSshHost: (host: string) => Promise<string | null>;
  private readonly probeUrl: (url: string) => Promise<boolean>;
  private readonly readTeaConfig?: () => TeaLoginEntry[];
  private readonly env: Record<string, string | undefined>;
  private readonly identityBridge?: GiteaIdentityBridge;

  constructor(options: ProjectGiteaResolverOptions = {}) {
    this.env = options.env ?? process.env;
    this.identityBridge = options.identityBridge;

    this.resolveGitRemote =
      options.resolveGitRemote ??
      (async (cwd: string) => {
        try {
          const { stdout } = await execFileAsync("git", ["config", "--get", "remote.origin.url"], {
            cwd,
            timeout: 5000,
          });
          return stdout.trim() || null;
        } catch {
          return null;
        }
      });

    this.runTea =
      options.runTea ??
      (async (args: string[]) => {
        const { stdout, stderr } = await execFileAsync("tea", args, {
          timeout: 5000,
        });
        return { stdout, stderr };
      });

    this.resolveSshHost =
      options.resolveSshHost ??
      (async (host: string) => {
        try {
          const { stdout } = await execFileAsync("ssh", ["-G", host], {
            timeout: 5000,
          });
          for (const line of stdout.split(/\r?\n/u)) {
            const trimmed = line.trim();
            const [key, value] = trimmed.split(/\s+/u);
            if (key?.toLowerCase() === "hostname" && value) {
              return value.toLowerCase();
            }
          }
        } catch {
          // ignore ssh error
        }
        return host.toLowerCase();
      });

    this.readTeaConfig = options.readTeaConfig;
    this.probeUrl =
      options.probeUrl ??
      (async (url: string) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          const res = await fetch(`${url.replace(/\/+$/, "")}/api/v1/version`, {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: controller.signal,
          }).finally(() => clearTimeout(timer));
          if (res.ok) {
            const data = (await res.json()) as { version?: string };
            return typeof data.version === "string";
          }
          return false;
        } catch {
          return false;
        }
      });
  }

  private readTeaConfigLogins(): TeaLoginEntry[] {
    const home = homedir();
    const configCandidates = [
      join(home, "Library/Application Support/tea/config.yml"),
      join(home, ".config/tea/config.yml"),
      join(this.env.APPDATA || home, "tea/config.yml"),
    ];

    for (const p of configCandidates) {
      if (existsSync(p)) {
        try {
          const raw = readFileSync(p, "utf8");
          const logins: TeaLoginEntry[] = [];
          const blocks = raw.split(/\n\s*-\s+name:\s*/);
          for (let i = 1; i < blocks.length; i++) {
            const b = blocks[i];
            const name = b
              .split("\n")[0]
              .trim()
              .replace(/^["'`]|["'`]$/g, "");
            const urlMatch = b.match(/url:\s*(.+)/);
            const tokenMatch = b.match(/token:\s*(.+)/);
            const sshMatch = b.match(/ssh_host:\s*(.+)/);
            logins.push({
              name,
              url: urlMatch ? urlMatch[1].trim().replace(/^["'`]|["'`]$/g, "") : undefined,
              token: tokenMatch ? tokenMatch[1].trim().replace(/^["'`]|["'`]$/g, "") : undefined,
              ssh_host: sshMatch ? sshMatch[1].trim().replace(/^["'`]|["'`]$/g, "") : undefined,
            });
          }
          if (logins.length > 0) return logins;
        } catch {
          // ignore read error
        }
      }
    }
    return [];
  }

  private async fetchTeaLogins(): Promise<TeaLoginEntry[]> {
    const results: TeaLoginEntry[] = [];
    // 1. Direct zero-config read from tea's config.yml (contains the actual auth token)
    const fileLogins = this.readTeaConfig ? this.readTeaConfig() : this.readTeaConfigLogins();
    results.push(...fileLogins);

    // 2. CLI output fallback or supplement (when config file is not at standard path or mock runner is provided)
    try {
      const { stdout } = await this.runTea(["login", "list", "-o", "json"]);
      const parsed = JSON.parse(stdout);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            !results.some((r) => (r.name && r.name === item.name) || (r.url && r.url === item.url))
          ) {
            results.push(item);
          }
        }
      }
    } catch {
      // ignore cli error
    }

    return results;
  }

  private async resolveEffectiveHost(location: GitRemoteLocation): Promise<string> {
    let effectiveHost = location.host.toLowerCase();
    if (location.transport === "ssh" || location.transport === "scp") {
      const sshResolved = await this.resolveSshHost(effectiveHost);
      if (sshResolved) {
        effectiveHost = sshResolved;
      }
    }
    return effectiveHost;
  }

  private async findMatchingTeaLogin(
    effectiveHost: string,
    locationPort?: string,
  ): Promise<TeaLoginEntry | null> {
    const teaLogins = await this.fetchTeaLogins();
    const hostCandidates = [effectiveHost.toLowerCase()];
    if (locationPort) {
      hostCandidates.push(`${effectiveHost.toLowerCase()}:${locationPort}`);
    }

    return (
      teaLogins.find((login) => {
        const candidates: string[] = [];
        if (login.ssh_host) {
          const sshHost = login.ssh_host.toLowerCase();
          candidates.push(sshHost);
          const [hostWithoutPort] = sshHost.split(":");
          if (hostWithoutPort) candidates.push(hostWithoutPort);
        }
        if (login.url) {
          try {
            candidates.push(new URL(login.url).hostname.toLowerCase());
          } catch {
            // ignore invalid url
          }
        }
        return hostCandidates.some((hc) => candidates.includes(hc));
      }) ?? null
    );
  }

  private hostScopedEnvTokenExists(effectiveHost: string): boolean {
    const normalizedHostKey = effectiveHost.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const value = this.env[`GITEA_TOKEN_${normalizedHostKey}`];
    return typeof value === "string" && value.trim() !== "";
  }

  private static teaLoginBindsHost(login: TeaLoginEntry, effectiveHost: string): boolean {
    const candidates = new Set<string>();
    const cleanHost = effectiveHost.trim().toLowerCase();
    if (cleanHost) {
      candidates.add(cleanHost);
    }
    const [hostWithoutPort] = cleanHost.split(":");
    if (hostWithoutPort) {
      candidates.add(hostWithoutPort);
    }
    if (login.url) {
      try {
        if (candidates.has(new URL(login.url).hostname.toLowerCase())) {
          return true;
        }
      } catch {
        // ignore invalid url
      }
    }
    if (login.ssh_host) {
      const sshHost = login.ssh_host.trim().toLowerCase();
      const [sshWithoutPort] = sshHost.split(":");
      if (candidates.has(sshHost) || (sshWithoutPort && candidates.has(sshWithoutPort))) {
        return true;
      }
    }
    return false;
  }

  private async probeCandidateUrls(host: string): Promise<string | null> {
    const candidates = [`https://${host}`, `http://${host}`, `http://${host}:3000`];
    for (const candidate of candidates) {
      if (await this.probeUrl(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private async determineBaseUrl(
    effectiveHost: string,
    location: GitRemoteLocation,
    matchedLogin: TeaLoginEntry | null,
  ): Promise<string | null> {
    if (location.transport === "http" || location.transport === "https") {
      const portPart = location.port ? `:${location.port}` : "";
      return `${location.transport}://${location.host}${portPart}`;
    }
    if (matchedLogin?.url) {
      return matchedLogin.url.replace(/\/+$/, "");
    }
    return this.probeCandidateUrls(effectiveHost);
  }

  private resolveToken(
    effectiveHost: string,
    location: GitRemoteLocation,
    matchedLogin: TeaLoginEntry | null,
    knownGiteaHost: boolean,
  ): string {
    // Never send a credential over plaintext HTTP.
    if (location.transport === "http") {
      return "";
    }
    const normalizedHostKey = effectiveHost.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const scopedToken = this.env[`GITEA_TOKEN_${normalizedHostKey}`];
    if (scopedToken) {
      return scopedToken;
    }
    if (
      matchedLogin?.token &&
      ProjectGiteaResolver.teaLoginBindsHost(matchedLogin, effectiveHost)
    ) {
      return matchedLogin.token;
    }
    // A bare GITEA_TOKEN carries no host binding of its own, so it may only be
    // used for hosts that are independently known to be Gitea servers (a
    // GITEA_TOKEN_<HOST> variable, a tea login URL/ssh_host, or an identity's
    // bound server URL).
    if (knownGiteaHost && this.env.GITEA_TOKEN) {
      return this.env.GITEA_TOKEN;
    }
    return "";
  }

  async resolveProject(
    project: {
      projectId: string;
      projectRootPath: string;
      projectDisplayName?: string;
    },
    options?: ResolveProjectOptions,
  ): Promise<ResolvedProjectGitea | null> {
    const remoteUrl = await this.resolveGitRemote(project.projectRootPath);
    if (!remoteUrl) return null;

    const location = parseGitRemoteLocation(remoteUrl);
    if (!location) return null;

    const identity: GitHubRemoteIdentity | null = parseGitHubRemoteIdentity(location.path);
    if (!identity) return null;

    const effectiveHost = await this.resolveEffectiveHost(location);
    if (effectiveHost === "github.com" || effectiveHost === "gitlab.com") {
      return null;
    }

    const matchedLogin = await this.findMatchingTeaLogin(effectiveHost, location.port);

    let identities: ResolvedGiteaIdentityRecord[] = [];
    if (this.identityBridge) {
      identities = (await this.identityBridge.loadIdentities(options?.paseo)).identities;
    }

    // A host counts as a known Gitea server when any credential source binds
    // it explicitly: a GITEA_TOKEN_<HOST> variable, a tea login URL/ssh_host,
    // or an identity with a bound server URL.
    const knownGiteaHost =
      this.hostScopedEnvTokenExists(effectiveHost) ||
      (matchedLogin
        ? ProjectGiteaResolver.teaLoginBindsHost(matchedLogin, effectiveHost)
        : false) ||
      identities.some(
        (item) =>
          this.identityBridge?.identityMatchesHost(item, effectiveHost, location.port) ?? false,
      );

    if (this.identityBridge) {
      const identityRes = this.identityBridge.resolveIdentityForHost({
        effectiveHost,
        locationPort: location.port,
        preferredIdentityId: options?.preferredIdentityId,
        identities,
      });

      if (identityRes.kind === "matched") {
        const identityBindsHost =
          this.identityBridge.identityMatchesHost(
            identityRes.identity,
            effectiveHost,
            location.port,
          ) ?? false;
        let baseUrl: string | null = null;
        if (location.transport === "http" || location.transport === "https") {
          const portPart = location.port ? `:${location.port}` : "";
          baseUrl = `${location.transport}://${location.host}${portPart}`;
        } else if (identityRes.identity.giteaUrl) {
          baseUrl = identityRes.identity.giteaUrl.replace(/\/+$/, "");
        } else {
          baseUrl = await this.determineBaseUrl(effectiveHost, location, matchedLogin);
        }
        if (!baseUrl) {
          return null;
        }
        // Plaintext HTTP base URLs never receive a credential.
        const identityToken =
          !baseUrl.startsWith("http://") && identityBindsHost ? identityRes.identity.token : "";
        return {
          projectId: project.projectId,
          projectPath: project.projectRootPath,
          projectName: project.projectDisplayName || identity.name,
          host: effectiveHost,
          baseUrl,
          token: identityToken,
          repoOwner: identity.owner,
          repoName: identity.name,
          authSource: identityRes.identity.source,
          activeIdentity: toActiveGiteaIdentity(identityRes.identity),
          ...(identityRes.identity.sshKeyPath
            ? { sshKeyPath: identityRes.identity.sshKeyPath }
            : {}),
        };
      }

      if (
        identityRes.kind === "missing_identity" ||
        identityRes.kind === "host_mismatch" ||
        identityRes.kind === "missing_token"
      ) {
        let baseUrl = await this.determineBaseUrl(effectiveHost, location, matchedLogin);
        if (!baseUrl && "identity" in identityRes && identityRes.identity.giteaUrl) {
          baseUrl = identityRes.identity.giteaUrl.replace(/\/+$/, "");
        }
        if (!baseUrl) {
          const portPart = location.port ? `:${location.port}` : "";
          baseUrl = `https://${effectiveHost}${portPart}`;
        }
        const activeIdentity =
          "identity" in identityRes ? toActiveGiteaIdentity(identityRes.identity) : null;
        return {
          projectId: project.projectId,
          projectPath: project.projectRootPath,
          projectName: project.projectDisplayName || identity.name,
          host: effectiveHost,
          baseUrl,
          token: "",
          repoOwner: identity.owner,
          repoName: identity.name,
          authSource: "anonymous",
          activeIdentity,
          errorMessage: identityRes.reason,
        };
      }
    }

    if (matchedLogin?.url && matchedLogin.token) {
      const loginBaseUrl = matchedLogin.url.replace(/\/+$/, "");
      return {
        projectId: project.projectId,
        projectPath: project.projectRootPath,
        projectName: project.projectDisplayName || identity.name,
        host: effectiveHost,
        baseUrl: loginBaseUrl,
        token: loginBaseUrl.startsWith("http://") ? "" : matchedLogin.token,
        repoOwner: identity.owner,
        repoName: identity.name,
        authSource: "tea",
      };
    }

    const baseUrl = await this.determineBaseUrl(effectiveHost, location, matchedLogin);
    if (!baseUrl) return null;

    // Plaintext HTTP base URLs never receive a credential.
    const token = baseUrl.startsWith("http://")
      ? ""
      : this.resolveToken(effectiveHost, location, matchedLogin, knownGiteaHost);

    return {
      projectId: project.projectId,
      projectPath: project.projectRootPath,
      projectName: project.projectDisplayName || identity.name,
      host: effectiveHost,
      baseUrl,
      token,
      repoOwner: identity.owner,
      repoName: identity.name,
      authSource: token ? "env" : "anonymous",
    };
  }
}
