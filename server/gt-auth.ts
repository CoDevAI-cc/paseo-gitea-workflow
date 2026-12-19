import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const SHELL_INJECTION_CHARS = /[\x00-\x1f\x7f`$;&|><\n\r]/;
export const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

const POLLUTING_GT_ENV_KEYS = [
  "GITEA_TOKEN",
  "GITEA_CLI_HOST",
  "GITEA_INSTANCE_URL",
  "GITEA_SERVER_URL",
  "GITHUB_SERVER_URL",
  "GITEA_CLI_USER",
  "GITEA_CLI_REPO",
  "GITEA_INSTANCE_SSH_HOST",
] as const;

const GT_STATUS_FIELDS = "active,credential_available,credential_store,error,host,method,user";

export interface ParsedGiteaEndpoint {
  origin: string;
  baseUrl: string;
  hostname: string;
  host: string;
}

export function parseGiteaEndpoint(rawUrl: string | null | undefined): ParsedGiteaEndpoint | null {
  if (!rawUrl || !rawUrl.trim() || CONTROL_CHAR_REGEX.test(rawUrl)) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return {
      origin: parsed.origin,
      baseUrl: `${parsed.origin}${cleanPath}`,
      hostname: parsed.hostname.toLowerCase(),
      host: parsed.host.toLowerCase(),
    };
  } catch {
    return null;
  }
}

export function normalizeAndValidateSshKeyPath(
  rawPath: string | null | undefined,
  homeDir: string = os.homedir(),
): string | null {
  if (typeof rawPath !== "string") {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed === "~" || SHELL_INJECTION_CHARS.test(trimmed)) {
    return null;
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(homeDir, trimmed.slice(2));
  }
  return trimmed;
}

export function buildSanitizedGtEnv(
  baseEnv: Record<string, string | undefined> = process.env,
): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }
  for (const key of POLLUTING_GT_ENV_KEYS) {
    delete sanitized[key];
  }
  return sanitized;
}

export function getDefaultGtConfigDirs(
  env: Record<string, string | undefined> = process.env,
  homeDir: string = os.homedir(),
): string[] {
  const explicitDir = env.GITEA_CLI_CONFIG_DIR?.trim();
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const appData = env.APPDATA?.trim();
  const candidates = [
    ...(explicitDir ? [explicitDir] : []),
    ...(xdgConfigHome ? [path.join(xdgConfigHome, "gitea-cli")] : []),
    path.join(homeDir, "Library", "Application Support", "gitea-cli"),
    path.join(homeDir, ".config", "gitea-cli"),
    ...(appData ? [path.join(appData, "gitea-cli")] : []),
  ];
  return [...new Set(candidates.map((dir) => path.resolve(dir)))];
}

function stripYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === "string") {
        return parsed.trim();
      }
    } catch {
      // Fall back to quote slicing
    }
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replaceAll("''", "'").trim();
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}

function stripYamlKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === "string") {
          return parsed.trim();
        }
      } catch {
        // Fall back to quote slicing
      }
      return trimmed.slice(1, -1).trim();
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replaceAll("''", "'").trim();
    }
  }
  return trimmed;
}

function lineIndent(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === " ") {
      count += 1;
    } else if (ch === "\t") {
      count += 2;
    } else {
      break;
    }
  }
  return count;
}

function resolveValidatedSshKey(
  rawSshKey: string | undefined,
  homeDir: string,
  checkSshKeyExists?: (candidatePath: string) => boolean,
): string | null {
  const normalized = normalizeAndValidateSshKeyPath(rawSshKey, homeDir);
  if (!normalized) {
    return null;
  }
  if (checkSshKeyExists) {
    return checkSshKeyExists(normalized) ? normalized : null;
  }
  try {
    return fs.existsSync(normalized) && fs.statSync(normalized).isFile() ? normalized : null;
  } catch {
    return null;
  }
}

export function parseGtConfigYaml(yamlContent: string): { defaultHost: string | null } {
  const lines = yamlContent.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || lineIndent(line) !== 0) {
      continue;
    }
    const match = trimmed.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (match && match[1].toLowerCase() === "default_host") {
      const endpoint = parseGiteaEndpoint(stripYamlScalar(match[2]));
      return { defaultHost: endpoint?.baseUrl ?? null };
    }
  }
  return { defaultHost: null };
}

export interface ParsedGtHostAccount {
  hostUrl: string;
  hostname: string;
  host: string;
  user: string;
  active: boolean;
  sshHost: string | null;
  authMethod: string;
  credentialStore: string;
  sshKeyPath: string | null;
}

export function parseGtHostsYaml(
  yamlContent: string,
  options?: {
    homeDir?: string;
    checkSshKeyExists?: (candidatePath: string) => boolean;
  },
): ParsedGtHostAccount[] {
  const homeDir = options?.homeDir ?? os.homedir();
  const lines = yamlContent.split(/\r?\n/);

  interface RawUserBlock {
    auth_method?: string;
    credential_store?: string;
    ssh_key?: string;
  }

  interface RawHostBlock {
    endpoint: ParsedGiteaEndpoint;
    user?: string;
    ssh_host?: string;
    users: Map<string, RawUserBlock>;
  }

  const hosts: RawHostBlock[] = [];
  let inHosts = false;
  let hostIndent: number | null = null;
  let currentHost: RawHostBlock | null = null;
  let inUsers = false;
  let usersIndent: number | null = null;
  let userIndent: number | null = null;
  let currentUserName: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const indent = lineIndent(line);

    if (indent === 0) {
      if (/^hosts\s*:\s*(?:#.*)?$/.test(trimmed)) {
        inHosts = true;
        hostIndent = null;
        currentHost = null;
        inUsers = false;
        usersIndent = null;
        userIndent = null;
        currentUserName = null;
      } else if (inHosts) {
        break;
      }
      continue;
    }

    if (!inHosts) {
      continue;
    }

    if (hostIndent === null || indent <= hostIndent) {
      inUsers = false;
      usersIndent = null;
      userIndent = null;
      currentUserName = null;
      hostIndent = indent;

      const withoutComment = trimmed.replace(/\s+#.*$/, "").trim();
      if (withoutComment.endsWith(":")) {
        const rawKey = stripYamlKey(withoutComment.slice(0, -1).trim());
        const endpoint = parseGiteaEndpoint(rawKey);
        if (endpoint) {
          currentHost = { endpoint, users: new Map() };
          hosts.push(currentHost);
        } else {
          currentHost = null;
        }
      } else {
        currentHost = null;
      }
      continue;
    }

    if (!currentHost) {
      continue;
    }

    if (inUsers && usersIndent !== null && indent <= usersIndent) {
      inUsers = false;
      usersIndent = null;
      userIndent = null;
      currentUserName = null;
    }

    if (inUsers) {
      if (userIndent === null || indent <= userIndent) {
        const withoutComment = trimmed.replace(/\s+#.*$/, "").trim();
        if (withoutComment.endsWith(":")) {
          const userName = stripYamlKey(withoutComment.slice(0, -1).trim());
          if (userName && !CONTROL_CHAR_REGEX.test(userName)) {
            currentUserName = userName;
            userIndent = indent;
            if (!currentHost.users.has(userName)) {
              currentHost.users.set(userName, {});
            }
          } else {
            currentUserName = null;
            userIndent = indent;
          }
        } else {
          currentUserName = null;
        }
        continue;
      }

      if (currentUserName) {
        const userBlock = currentHost.users.get(currentUserName);
        const match = trimmed.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
        if (userBlock && match) {
          const key = match[1].toLowerCase();
          const val = stripYamlScalar(match[2]);
          if (key === "auth_method" || key === "credential_store" || key === "ssh_key") {
            userBlock[key] = val;
          }
        }
      }
      continue;
    }

    const match = trimmed.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) {
      continue;
    }
    const key = match[1].toLowerCase();
    const rawVal = match[2].trim();
    if (key === "users") {
      if (!rawVal || rawVal.startsWith("#")) {
        inUsers = true;
        usersIndent = indent;
        userIndent = null;
        currentUserName = null;
      }
      continue;
    }
    const val = stripYamlScalar(rawVal);
    if (key === "user") {
      currentHost.user = val;
    } else if (key === "ssh_host") {
      currentHost.ssh_host = val;
    }
  }

  const results: ParsedGtHostAccount[] = [];
  for (const hostBlock of hosts) {
    const activeUser = hostBlock.user?.trim() || "";
    const sshHost = hostBlock.ssh_host?.trim() || null;

    if (hostBlock.users.size === 0) {
      if (!activeUser || CONTROL_CHAR_REGEX.test(activeUser)) {
        continue;
      }
      results.push({
        hostUrl: hostBlock.endpoint.baseUrl,
        hostname: hostBlock.endpoint.hostname,
        host: hostBlock.endpoint.host,
        user: activeUser,
        active: true,
        sshHost,
        authMethod: "token",
        credentialStore: "",
        sshKeyPath: null,
      });
      continue;
    }

    for (const [userName, meta] of hostBlock.users.entries()) {
      const sshKeyPath = resolveValidatedSshKey(meta.ssh_key, homeDir, options?.checkSshKeyExists);
      results.push({
        hostUrl: hostBlock.endpoint.baseUrl,
        hostname: hostBlock.endpoint.hostname,
        host: hostBlock.endpoint.host,
        user: userName,
        active: activeUser
          ? userName.toLowerCase() === activeUser.toLowerCase()
          : hostBlock.users.size === 1,
        sshHost,
        authMethod: meta.auth_method?.trim().toLowerCase() || "token",
        credentialStore: meta.credential_store?.trim().toLowerCase() || "",
        sshKeyPath,
      });
    }
  }

  return results;
}

export interface GtExecResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export type RunGtFn = (args: string[], env: NodeJS.ProcessEnv) => Promise<GtExecResult>;

async function defaultRunGt(args: string[], env: NodeJS.ProcessEnv): Promise<GtExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync("gt", args, {
      timeout: 5_000,
      env,
    });
    return {
      ok: true,
      exitCode: 0,
      stdout: stdout ?? "",
      stderr: stderr ?? "",
    };
  } catch (error) {
    const err = error as { code?: unknown; stdout?: unknown; stderr?: unknown };
    return {
      ok: false,
      exitCode: typeof err?.code === "number" ? err.code : null,
      stdout: typeof err?.stdout === "string" ? err.stdout : "",
      stderr: typeof err?.stderr === "string" ? err.stderr : "",
    };
  }
}

export interface GtAccountEntry {
  id: string;
  hostUrl: string;
  hostname: string;
  host: string;
  user: string;
  sshHost: string | null;
  sshKeyPath: string | null;
  authMethod: string;
  credentialStore: string;
  credentialAvailable: boolean;
  canFetchToken: boolean;
  isDefault: boolean;
  error: string | null;
}

export function gtAccountBindsHost(
  account: Pick<GtAccountEntry, "hostUrl" | "sshHost">,
  effectiveHost: string,
  locationPort?: string,
): boolean {
  const cleanHost = effectiveHost.trim().toLowerCase();
  if (!cleanHost) {
    return false;
  }
  const candidates = new Set<string>([cleanHost]);
  if (locationPort) {
    candidates.add(`${cleanHost}:${locationPort}`);
  }
  const [hostWithoutPort] = cleanHost.split(":");
  if (hostWithoutPort) {
    candidates.add(hostWithoutPort);
  }
  if (account.sshHost) {
    const sshHostLower = account.sshHost.trim().toLowerCase();
    const [sshWithoutPort] = sshHostLower.split(":");
    if (candidates.has(sshHostLower) || (sshWithoutPort ? candidates.has(sshWithoutPort) : false)) {
      return true;
    }
  }
  if (account.hostUrl) {
    const endpoint = parseGiteaEndpoint(account.hostUrl);
    if (endpoint) {
      return candidates.has(endpoint.hostname) || candidates.has(endpoint.host);
    }
  }
  return false;
}

export interface GtAuthClientOptions {
  runGt?: RunGtFn;
  configDirs?: readonly string[];
  env?: Record<string, string | undefined>;
  homeDir?: string;
  checkSshKeyExists?: (candidatePath: string) => boolean;
}

interface RawGtStatusEntry {
  active?: unknown;
  credential_available?: unknown;
  credential_store?: unknown;
  error?: unknown;
  host?: unknown;
  method?: unknown;
  user?: unknown;
}

export class GtAuthClient {
  private readonly runGt: RunGtFn;
  private readonly configDirs: readonly string[];
  private readonly env: Record<string, string | undefined>;
  private readonly homeDir: string;
  private readonly checkSshKeyExists?: (candidatePath: string) => boolean;
  private inflightListPromise: Promise<GtAccountEntry[]> | null = null;

  constructor(options: GtAuthClientOptions = {}) {
    this.env = options.env ?? process.env;
    this.homeDir = options.homeDir ?? os.homedir();
    this.configDirs = options.configDirs ?? getDefaultGtConfigDirs(this.env, this.homeDir);
    this.runGt = options.runGt ?? defaultRunGt;
    this.checkSshKeyExists = options.checkSshKeyExists;
  }

  private readLocalMetadata(): {
    defaultHost: string | null;
    hostSshMap: Map<string, string>;
    accounts: ParsedGtHostAccount[];
  } {
    let defaultHost: string | null = null;
    const seenConfigFiles = new Set<string>();
    const seenHostFiles = new Set<string>();
    const hostSshMap = new Map<string, string>();
    const seenAccounts = new Set<string>();
    const accounts: ParsedGtHostAccount[] = [];

    for (const dir of this.configDirs) {
      const configPath = path.join(dir, "config.yml");
      if (!defaultHost) {
        try {
          if (fs.existsSync(configPath) && fs.statSync(configPath).isFile()) {
            const realConfig = fs.realpathSync(configPath);
            if (!seenConfigFiles.has(realConfig)) {
              seenConfigFiles.add(realConfig);
              const parsed = parseGtConfigYaml(fs.readFileSync(realConfig, "utf8"));
              if (parsed.defaultHost) {
                defaultHost = parsed.defaultHost;
              }
            }
          }
        } catch {
          // Ignore unreadable config.yml
        }
      }

      const hostsPath = path.join(dir, "hosts.yml");
      try {
        if (fs.existsSync(hostsPath) && fs.statSync(hostsPath).isFile()) {
          const realHosts = fs.realpathSync(hostsPath);
          if (!seenHostFiles.has(realHosts)) {
            seenHostFiles.add(realHosts);
            const parsedAccounts = parseGtHostsYaml(fs.readFileSync(realHosts, "utf8"), {
              homeDir: this.homeDir,
              checkSshKeyExists: this.checkSshKeyExists,
            });
            for (const entry of parsedAccounts) {
              const hostKey = entry.hostUrl.toLowerCase();
              if (entry.sshHost && !hostSshMap.has(hostKey)) {
                hostSshMap.set(hostKey, entry.sshHost);
              }
              const accountKey = `${hostKey}::${entry.user.toLowerCase()}`;
              if (!seenAccounts.has(accountKey)) {
                seenAccounts.add(accountKey);
                accounts.push(entry);
              }
            }
          }
        }
      } catch {
        // Ignore unreadable hosts.yml
      }
    }

    return { defaultHost, hostSshMap, accounts };
  }

  private async loadAccountsOnce(): Promise<GtAccountEntry[]> {
    const { defaultHost, hostSshMap, accounts: fileAccounts } = this.readLocalMetadata();
    const fileAccountMap = new Map<string, ParsedGtHostAccount>();
    for (const entry of fileAccounts) {
      fileAccountMap.set(`${entry.hostUrl.toLowerCase()}::${entry.user.toLowerCase()}`, entry);
    }

    interface MergedEntry extends GtAccountEntry {
      active: boolean;
    }

    const merged: MergedEntry[] = [];
    const seenKeys = new Set<string>();

    try {
      const res = await this.runGt(
        ["auth", "status", "--no-input", "--json", GT_STATUS_FIELDS],
        buildSanitizedGtEnv(this.env),
      );
      if (res.ok && res.exitCode === 0 && res.stdout.trim()) {
        const parsed: unknown = JSON.parse(res.stdout);
        if (Array.isArray(parsed)) {
          for (const raw of parsed as RawGtStatusEntry[]) {
            if (!raw || typeof raw !== "object") {
              continue;
            }
            const store =
              typeof raw.credential_store === "string"
                ? raw.credential_store.trim().toLowerCase()
                : "";
            if (store === "environment") {
              continue;
            }
            const rawHost = typeof raw.host === "string" ? raw.host.trim() : "";
            const user = typeof raw.user === "string" ? raw.user.trim() : "";
            if (!rawHost || !user || CONTROL_CHAR_REGEX.test(user)) {
              continue;
            }
            const endpoint = parseGiteaEndpoint(rawHost);
            if (!endpoint) {
              continue;
            }
            const hostKey = endpoint.baseUrl.toLowerCase();
            const accountKey = `${hostKey}::${user.toLowerCase()}`;
            if (seenKeys.has(accountKey)) {
              continue;
            }
            seenKeys.add(accountKey);

            const fileMeta = fileAccountMap.get(accountKey);
            const authMethod =
              typeof raw.method === "string" && raw.method.trim()
                ? raw.method.trim().toLowerCase()
                : (fileMeta?.authMethod ?? "token");
            const credentialAvailable = Boolean(raw.credential_available);
            const canFetchToken =
              credentialAvailable &&
              authMethod !== "ssh" &&
              store !== "environment" &&
              !endpoint.baseUrl.startsWith("http://");

            merged.push({
              id: `gt:${user}@${endpoint.host}`,
              hostUrl: endpoint.baseUrl,
              hostname: endpoint.hostname,
              host: endpoint.host,
              user,
              active: Boolean(raw.active),
              sshHost: hostSshMap.get(hostKey) ?? fileMeta?.sshHost ?? null,
              sshKeyPath: fileMeta?.sshKeyPath ?? null,
              authMethod,
              credentialStore: store || fileMeta?.credentialStore || "",
              credentialAvailable,
              canFetchToken,
              isDefault: false,
              error: typeof raw.error === "string" && raw.error.trim() ? raw.error.trim() : null,
            });
          }
        }
      }
    } catch {
      // Ignore CLI execution or JSON parse failure; fall back to hosts.yml metadata
    }

    for (const fileMeta of fileAccounts) {
      const hostKey = fileMeta.hostUrl.toLowerCase();
      const accountKey = `${hostKey}::${fileMeta.user.toLowerCase()}`;
      if (seenKeys.has(accountKey)) {
        continue;
      }
      seenKeys.add(accountKey);
      merged.push({
        id: `gt:${fileMeta.user}@${fileMeta.host}`,
        hostUrl: fileMeta.hostUrl,
        hostname: fileMeta.hostname,
        host: fileMeta.host,
        user: fileMeta.user,
        active: fileMeta.active,
        sshHost: fileMeta.sshHost,
        sshKeyPath: fileMeta.sshKeyPath,
        authMethod: fileMeta.authMethod,
        credentialStore: fileMeta.credentialStore,
        credentialAvailable: false,
        canFetchToken: false,
        isDefault: false,
        error: null,
      });
    }

    const defaultHostLower = defaultHost?.toLowerCase() ?? null;
    const defaultHostMatched = defaultHostLower
      ? merged.some((entry) => entry.hostUrl.toLowerCase() === defaultHostLower)
      : false;

    let assignedDefault = false;
    if (defaultHostMatched && defaultHostLower) {
      for (const entry of merged) {
        if (entry.hostUrl.toLowerCase() === defaultHostLower && entry.active) {
          entry.isDefault = true;
          assignedDefault = true;
          break;
        }
      }
      if (!assignedDefault) {
        for (const entry of merged) {
          if (entry.hostUrl.toLowerCase() === defaultHostLower) {
            entry.isDefault = true;
            assignedDefault = true;
            break;
          }
        }
      }
    } else {
      for (const entry of merged) {
        if (entry.active) {
          entry.isDefault = true;
          assignedDefault = true;
          break;
        }
      }
    }

    return merged.map(({ active: _active, ...entry }) => entry);
  }

  listAccounts(): Promise<GtAccountEntry[]> {
    if (!this.inflightListPromise) {
      this.inflightListPromise = this.loadAccountsOnce().finally(() => {
        this.inflightListPromise = null;
      });
    }
    return this.inflightListPromise;
  }

  async fetchToken(hostUrl: string, user: string): Promise<string> {
    const cleanHost = hostUrl?.trim() ?? "";
    const cleanUser = user?.trim() ?? "";
    if (
      !cleanHost ||
      !cleanUser ||
      cleanHost.startsWith("http://") ||
      CONTROL_CHAR_REGEX.test(cleanHost) ||
      CONTROL_CHAR_REGEX.test(cleanUser)
    ) {
      return "";
    }
    try {
      const res = await this.runGt(
        ["auth", "token", "--no-input", "--host", cleanHost, "--user", cleanUser],
        buildSanitizedGtEnv(this.env),
      );
      if (!res.ok || res.exitCode !== 0) {
        return "";
      }
      const token = res.stdout.trim();
      if (!token || CONTROL_CHAR_REGEX.test(token)) {
        return "";
      }
      return token;
    } catch {
      return "";
    }
  }
}
