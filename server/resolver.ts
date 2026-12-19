import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  parseGitRemoteLocation,
  parseGitHubRemoteIdentity,
  type GitRemoteLocation,
  type GitHubRemoteIdentity,
} from "./git-remote.js";
import type { ResolvedProjectGitea } from "../shared/types.js";
import {
  GtAuthClient,
  gtAccountBindsHost,
  parseGiteaEndpoint,
  type GtAccountEntry,
  type ParsedGiteaEndpoint,
  type RunGtFn,
} from "./gt-auth.js";
import {
  getDefaultTeaConfigPaths,
  readLocalTeaLogins,
  teaLoginBindsHost,
  type ParsedTeaConfigLogin,
} from "./tea-fallback.js";
import {
  toActiveGiteaIdentity,
  type GiteaIdentityBridge,
  type ResolvedGiteaIdentityRecord,
} from "./identity-bridge.js";

const execFileAsync = promisify(execFile);

export interface ProjectGiteaResolverOptions {
  resolveGitRemote?: (cwd: string) => Promise<string | null>;
  runGt?: RunGtFn;
  gtConfigDirs?: readonly string[];
  teaConfigPaths?: readonly string[];
  gtAuth?: GtAuthClient;
  resolveSshHost?: (host: string) => Promise<string | null>;
  probeUrl?: (url: string) => Promise<boolean>;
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

export class ProjectGiteaResolver {
  private readonly resolveGitRemote: (cwd: string) => Promise<string | null>;
  private readonly gtAuth: GtAuthClient;
  private readonly teaConfigPaths: readonly string[];
  private readonly resolveSshHost: (host: string) => Promise<string | null>;
  private readonly probeUrl: (url: string) => Promise<boolean>;
  private readonly env: Record<string, string | undefined>;
  private readonly identityBridge?: GiteaIdentityBridge;

  constructor(options: ProjectGiteaResolverOptions = {}) {
    this.env = options.env ?? process.env;
    this.identityBridge = options.identityBridge;
    this.teaConfigPaths = options.teaConfigPaths ?? getDefaultTeaConfigPaths(this.env);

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

    this.gtAuth =
      options.gtAuth ??
      new GtAuthClient({
        runGt: options.runGt,
        configDirs: options.gtConfigDirs,
        env: this.env,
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

  private static isHttpsUrl(url: string): boolean {
    return Boolean(parseGiteaEndpoint(url)?.origin.startsWith("https://"));
  }

  private async findMatchingGtAccount(
    effectiveHost: string,
    locationPort?: string,
    budgetDeadlineMs?: number,
  ): Promise<GtAccountEntry | null> {
    const accounts = await this.gtAuth.listAccounts(
      budgetDeadlineMs !== undefined ? { budgetDeadlineMs } : undefined,
    );
    const matching = accounts.filter((account) =>
      gtAccountBindsHost(account, effectiveHost, locationPort),
    );
    if (matching.length === 0) {
      return null;
    }
    return matching.find((account) => account.isDefault) ?? matching[0];
  }

  private findMatchingTeaLogin(
    effectiveHost: string,
    locationPort?: string,
  ): ParsedTeaConfigLogin | null {
    const logins = readLocalTeaLogins({
      teaConfigPaths: this.teaConfigPaths,
      env: this.env,
    });
    const matching = logins.filter((login) =>
      teaLoginBindsHost(login, effectiveHost, locationPort),
    );
    if (matching.length === 0) {
      return null;
    }
    return matching.find((login) => login.isDefault) ?? matching[0];
  }

  private resolveEnvBoundEndpoint(
    effectiveHost: string,
    location: GitRemoteLocation,
  ): ParsedGiteaEndpoint | null {
    if (location.transport === "http") {
      return null;
    }
    const rawEnvUrl = this.env.GITEA_INSTANCE_URL?.trim() || this.env.GITEA_CLI_HOST?.trim() || "";
    const endpoint = parseGiteaEndpoint(rawEnvUrl);
    if (!endpoint || !endpoint.origin.startsWith("https://")) {
      return null;
    }
    if (location.transport === "https") {
      let endpointPort = "443";
      try {
        endpointPort = new URL(endpoint.baseUrl).port || "443";
      } catch {
        return null;
      }
      const remotePort = location.port || "443";
      return endpoint.hostname === effectiveHost.toLowerCase() && endpointPort === remotePort
        ? endpoint
        : null;
    }
    const [hostWithoutPort] = effectiveHost.toLowerCase().split(":");
    return hostWithoutPort && endpoint.hostname === hostWithoutPort ? endpoint : null;
  }

  private hostScopedEnvTokenExists(effectiveHost: string): boolean {
    const normalizedHostKey = effectiveHost.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const value = this.env[`GITEA_TOKEN_${normalizedHostKey}`];
    return typeof value === "string" && value.trim() !== "";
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
    matchedBaseUrl: string | null,
  ): Promise<string | null> {
    if (location.transport === "http" || location.transport === "https") {
      const portPart = location.port ? `:${location.port}` : "";
      return `${location.transport}://${location.host}${portPart}`;
    }
    if (matchedBaseUrl) {
      return matchedBaseUrl.replace(/\/+$/, "");
    }
    return this.probeCandidateUrls(effectiveHost);
  }

  private resolveToken(
    effectiveHost: string,
    location: GitRemoteLocation,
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
    // A bare GITEA_TOKEN carries no host binding of its own, so it may only be
    // used for hosts that are independently known to be Gitea servers (a
    // GITEA_TOKEN_<HOST> variable, GITEA_INSTANCE_URL/GITEA_CLI_HOST, a gt
    // account URL/ssh_host, a tea login URL/ssh_host, or an identity's bound URL).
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

    const envBoundEndpoint = this.resolveEnvBoundEndpoint(effectiveHost, location);
    const budgetDeadlineMs = Date.now() + this.gtAuth.getTotalBudgetMs();

    let identities: ResolvedGiteaIdentityRecord[] = [];
    let matchedAccount: GtAccountEntry | null = null;
    let matchedTeaLogin: ParsedTeaConfigLogin | null = null;
    let matchedBaseUrl: string | null = null;

    if (this.identityBridge) {
      identities = (await this.identityBridge.loadIdentities(options?.paseo)).identities;
      matchedBaseUrl =
        identities.find(
          (item) =>
            (this.identityBridge?.identityMatchesHost(item, effectiveHost, location.port) ??
              false) &&
            Boolean(item.giteaUrl),
        )?.giteaUrl ??
        envBoundEndpoint?.baseUrl ??
        null;
    } else {
      matchedAccount = await this.findMatchingGtAccount(
        effectiveHost,
        location.port,
        budgetDeadlineMs,
      );
      matchedTeaLogin = this.findMatchingTeaLogin(effectiveHost, location.port);
      matchedBaseUrl =
        matchedAccount?.hostUrl ?? matchedTeaLogin?.giteaUrl ?? envBoundEndpoint?.baseUrl ?? null;
    }

    // A host counts as a known Gitea server when any credential source binds
    // it explicitly: GITEA_TOKEN_<HOST>, GITEA_INSTANCE_URL/GITEA_CLI_HOST,
    // a gt account URL/ssh_host, a tea login URL/ssh_host, or an identity's
    // bound server URL.
    const knownGiteaHost =
      this.hostScopedEnvTokenExists(effectiveHost) ||
      Boolean(envBoundEndpoint) ||
      (matchedAccount ? gtAccountBindsHost(matchedAccount, effectiveHost, location.port) : false) ||
      (matchedTeaLogin
        ? teaLoginBindsHost(matchedTeaLogin, effectiveHost, location.port)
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
          baseUrl = await this.determineBaseUrl(effectiveHost, location, matchedBaseUrl);
        }
        if (!baseUrl) {
          return null;
        }
        // Plaintext HTTP base URLs never receive a credential.
        const identityToken =
          ProjectGiteaResolver.isHttpsUrl(baseUrl) && identityBindsHost
            ? identityRes.identity.token
            : "";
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
        let baseUrl = await this.determineBaseUrl(effectiveHost, location, matchedBaseUrl);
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

    if (
      matchedAccount &&
      matchedAccount.hostUrl &&
      matchedAccount.canFetchToken &&
      location.transport !== "http" &&
      gtAccountBindsHost(matchedAccount, effectiveHost, location.port)
    ) {
      const loginBaseUrl = matchedAccount.hostUrl.replace(/\/+$/, "");
      if (ProjectGiteaResolver.isHttpsUrl(loginBaseUrl)) {
        const gtToken = await this.gtAuth.fetchToken(loginBaseUrl, matchedAccount.user, {
          configDir: matchedAccount.configDir ?? undefined,
          budgetDeadlineMs,
        });
        if (gtToken) {
          return {
            projectId: project.projectId,
            projectPath: project.projectRootPath,
            projectName: project.projectDisplayName || identity.name,
            host: effectiveHost,
            baseUrl: loginBaseUrl,
            token: gtToken,
            repoOwner: identity.owner,
            repoName: identity.name,
            authSource: "gt",
          };
        }
      }
    }

    if (
      matchedTeaLogin?.giteaUrl &&
      matchedTeaLogin.token &&
      location.transport !== "http" &&
      teaLoginBindsHost(matchedTeaLogin, effectiveHost, location.port)
    ) {
      const teaBaseUrl = matchedTeaLogin.giteaUrl.replace(/\/+$/, "");
      if (ProjectGiteaResolver.isHttpsUrl(teaBaseUrl)) {
        return {
          projectId: project.projectId,
          projectPath: project.projectRootPath,
          projectName: project.projectDisplayName || identity.name,
          host: effectiveHost,
          baseUrl: teaBaseUrl,
          token: matchedTeaLogin.token,
          repoOwner: identity.owner,
          repoName: identity.name,
          authSource: "tea",
        };
      }
    }

    const baseUrl = await this.determineBaseUrl(effectiveHost, location, matchedBaseUrl);
    if (!baseUrl) return null;

    // Plaintext HTTP base URLs never receive a credential.
    const token = ProjectGiteaResolver.isHttpsUrl(baseUrl)
      ? this.resolveToken(effectiveHost, location, knownGiteaHost)
      : "";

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
