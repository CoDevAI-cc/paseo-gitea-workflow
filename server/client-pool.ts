import { GiteaClient, type GiteaClientConfig } from "./gitea-client.js";

export interface GiteaClientPoolConfig extends GiteaClientConfig {
  identityId?: string;
}

export class GiteaClientPool {
  private clients = new Map<string, GiteaClient>();

  getClient(config: GiteaClientPoolConfig): GiteaClient {
    if (config.identityId && !config.giteaToken) {
      throw new Error(
        `Selected Gitea identity (${config.identityId}) has no valid token for this run`,
      );
    }
    // Tokens must come from the resolver, which only attaches credentials that
    // are bound to the project's host. Never fall back to a bare process env
    // token here: it would leak GITEA_TOKEN to non-Gitea servers.
    const token = config.giteaToken || "";
    const effectiveConfig = { ...config, giteaToken: token };
    const key = `${config.giteaUrl}::${config.repoOwner}::${config.repoName}::${token}`;
    let client = this.clients.get(key);
    if (!client) {
      client = new GiteaClient(effectiveConfig);
      this.clients.set(key, client);
    }
    return client;
  }

  hasClient(config: GiteaClientConfig): boolean {
    const key = `${config.giteaUrl}::${config.repoOwner}::${config.repoName}::${config.giteaToken}`;
    return this.clients.has(key);
  }

  clear(): void {
    this.clients.clear();
  }
}
