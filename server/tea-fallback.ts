import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CONTROL_CHAR_REGEX,
  normalizeAndValidateSshKeyPath,
  parseGiteaEndpoint,
} from "./gt-auth.js";

export interface ParsedTeaConfigLogin {
  loginName: string;
  giteaUrl: string | null;
  giteaHostname: string | null;
  giteaUsername: string | null;
  sshHost: string | null;
  token: string;
  sshKeyPath: string | null;
  isDefault: boolean;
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

export function getDefaultTeaConfigPaths(
  env: Record<string, string | undefined> = process.env,
  homeDir: string = os.homedir(),
): string[] {
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const appData = env.APPDATA?.trim();
  const candidates = [
    path.join(homeDir, "Library", "Application Support", "tea", "config.yml"),
    ...(xdgConfigHome ? [path.join(xdgConfigHome, "tea", "config.yml")] : []),
    path.join(homeDir, ".config", "tea", "config.yml"),
    ...(appData ? [path.join(appData, "tea", "config.yml")] : []),
  ];
  return [...new Set(candidates.map((p) => path.resolve(p)))];
}

export function parseTeaConfigYaml(
  yamlContent: string,
  options?: {
    homeDir?: string;
    checkSshKeyExists?: (candidatePath: string) => boolean;
  },
): ParsedTeaConfigLogin[] {
  const homeDir = options?.homeDir ?? os.homedir();
  const lines = yamlContent.split(/\r?\n/);

  interface RawLoginItem {
    name?: string;
    url?: string;
    token?: string;
    default?: string;
    user?: string;
    ssh_host?: string;
    ssh_key?: string;
  }

  const rawItems: RawLoginItem[] = [];
  let current: RawLoginItem | null = null;
  let inLogins = false;

  const applyKeyVal = (target: RawLoginItem, text: string) => {
    const match = text.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) {
      return;
    }
    const key = match[1].toLowerCase();
    const val = stripYamlScalar(match[2]);
    if (
      key === "name" ||
      key === "url" ||
      key === "token" ||
      key === "default" ||
      key === "user" ||
      key === "ssh_host" ||
      key === "ssh_key"
    ) {
      target[key] = val;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    if (/^logins\s*:/.test(trimmed) && !line.startsWith(" ") && !line.startsWith("\t")) {
      inLogins = true;
      current = null;
      continue;
    }

    if (!inLogins) {
      continue;
    }

    if (
      /^[a-zA-Z0-9_-]+\s*:/.test(line) &&
      !line.startsWith(" ") &&
      !line.startsWith("\t") &&
      !line.startsWith("-")
    ) {
      break;
    }

    if (trimmed === "-" || trimmed.startsWith("- ")) {
      current = {};
      rawItems.push(current);
      if (trimmed.startsWith("- ")) {
        const rest = trimmed.slice(2).trim();
        if (rest) {
          applyKeyVal(current, rest);
        }
      }
      continue;
    }

    if (current) {
      applyKeyVal(current, trimmed);
    }
  }

  const results: ParsedTeaConfigLogin[] = [];
  for (const raw of rawItems) {
    const parsedEndpoint = parseGiteaEndpoint(raw.url);
    const name = raw.name?.trim() || "";
    const user = raw.user?.trim() || "";
    const loginName = name || user || parsedEndpoint?.hostname || "";
    if (!loginName) {
      continue;
    }
    const giteaUsername = user || null;
    const rawToken = raw.token?.trim() || "";
    const isHttps = Boolean(parsedEndpoint && parsedEndpoint.origin.startsWith("https://"));
    const token = isHttps && rawToken && !CONTROL_CHAR_REGEX.test(rawToken) ? rawToken : "";
    const normalizedSsh = normalizeAndValidateSshKeyPath(raw.ssh_key, homeDir);
    let sshKeyPath: string | null = null;
    if (normalizedSsh) {
      if (options?.checkSshKeyExists) {
        sshKeyPath = options.checkSshKeyExists(normalizedSsh) ? normalizedSsh : null;
      } else {
        try {
          if (fs.existsSync(normalizedSsh) && fs.statSync(normalizedSsh).isFile()) {
            sshKeyPath = normalizedSsh;
          }
        } catch {
          sshKeyPath = null;
        }
      }
    }
    const sshHost = raw.ssh_host?.trim() || null;
    const isDefault = (raw.default?.trim().toLowerCase() ?? "") === "true";

    results.push({
      loginName,
      giteaUrl: parsedEndpoint?.baseUrl ?? null,
      giteaHostname: parsedEndpoint?.hostname ?? null,
      giteaUsername,
      sshHost,
      token,
      sshKeyPath,
      isDefault,
    });
  }

  return results;
}

export function readLocalTeaLogins(options?: {
  teaConfigPaths?: readonly string[];
  env?: Record<string, string | undefined>;
  homeDir?: string;
  checkSshKeyExists?: (candidatePath: string) => boolean;
}): ParsedTeaConfigLogin[] {
  const homeDir = options?.homeDir ?? os.homedir();
  const candidates = options?.teaConfigPaths ?? getDefaultTeaConfigPaths(options?.env, homeDir);
  const seenFiles = new Set<string>();
  const seenLogins = new Set<string>();
  const results: ParsedTeaConfigLogin[] = [];

  for (const candidatePath of candidates) {
    let realCandidate = path.resolve(candidatePath);
    try {
      if (!fs.existsSync(candidatePath) || !fs.statSync(candidatePath).isFile()) {
        continue;
      }
      realCandidate = fs.realpathSync(candidatePath);
    } catch {
      continue;
    }
    if (seenFiles.has(realCandidate)) {
      continue;
    }
    seenFiles.add(realCandidate);

    try {
      const content = fs.readFileSync(realCandidate, "utf8");
      const parsed = parseTeaConfigYaml(content, {
        homeDir,
        checkSshKeyExists: options?.checkSshKeyExists,
      });
      for (const login of parsed) {
        const key = login.loginName.toLowerCase();
        if (seenLogins.has(key)) {
          continue;
        }
        seenLogins.add(key);
        results.push(login);
      }
    } catch {
      // Ignore unreadable fallback config
    }
  }

  return results;
}

export function teaLoginBindsHost(
  login: Pick<ParsedTeaConfigLogin, "giteaUrl" | "sshHost">,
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
  if (login.sshHost) {
    const sshHostLower = login.sshHost.trim().toLowerCase();
    const [sshWithoutPort] = sshHostLower.split(":");
    if (candidates.has(sshHostLower) || (sshWithoutPort ? candidates.has(sshWithoutPort) : false)) {
      return true;
    }
  }
  if (login.giteaUrl) {
    const parsed = parseGiteaEndpoint(login.giteaUrl);
    if (parsed) {
      return candidates.has(parsed.hostname) || candidates.has(parsed.host);
    }
  }
  return false;
}
