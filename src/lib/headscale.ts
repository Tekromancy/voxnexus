import { loadConfig, type VoxNexusConfig } from './config';

export interface HeadscaleUser {
  id: string;
  name: string;
}

export interface HeadscaleNode {
  id: string;
  name: string;
  givenName: string;
  user: string;
  ipAddresses: string[];
  online: boolean;
  forcedTags: string[];
}

export interface HeadscalePreAuthKey {
  id: string;
  user: string;
  key: string;
  expiration?: string;
  aclTags: string[];
}

export function sanitizeHeadscaleUsername(raw: string): string {
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!norm || norm.length > 63) {
    throw new Error('Invalid Headscale username');
  }
  return norm;
}

export class HeadscaleClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(cfg: VoxNexusConfig = loadConfig()) {
    this.baseUrl = cfg.headscaleApiUrl.replace(/\/+$/, '');
    this.apiKey = cfg.headscaleApiKey;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.apiKey) {
      throw new Error('Headscale API key is not configured (VOXNEXUS_HEADSCALE_API_KEY)');
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      cache: 'no-store',
    });
    const text = await res.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }
    if (!res.ok) {
      const msg =
        typeof parsed === 'object' && parsed && 'message' in parsed
          ? String((parsed as { message: unknown }).message)
          : text || `Headscale HTTP ${res.status}`;
      throw new Error(`Headscale API error (${res.status}): ${msg}`);
    }
    return parsed as T;
  }

  async listUsers(): Promise<HeadscaleUser[]> {
    const data = await this.request<{ users?: Array<{ id?: string | number; name?: string }> }>('/api/v1/user');
    return (data.users || []).map((u) => ({ id: String(u.id ?? ''), name: String(u.name ?? '') }));
  }

  async ensureUser(rawName: string): Promise<HeadscaleUser> {
    const name = sanitizeHeadscaleUsername(rawName);
    const existing = (await this.listUsers()).find((u) => u.name.toLowerCase() === name);
    if (existing) return existing;
    const created = await this.request<{ user?: { id?: string | number; name?: string } }>('/api/v1/user', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    return { id: String(created.user?.id ?? ''), name: String(created.user?.name ?? name) };
  }

  async listNodes(user?: string): Promise<HeadscaleNode[]> {
    const query = user ? `?user=${encodeURIComponent(sanitizeHeadscaleUsername(user))}` : '';
    const data = await this.request<{ nodes?: Array<Record<string, unknown>> }>(`/api/v1/node${query}`);
    return (data.nodes || []).map((n) => {
      const userObj = n.user as { name?: string } | string | undefined;
      return {
        id: String(n.id ?? ''),
        name: String(n.name ?? ''),
        givenName: String(n.givenName ?? n.given_name ?? n.name ?? ''),
        user: typeof userObj === 'string' ? userObj : String(userObj?.name ?? ''),
        ipAddresses: Array.isArray(n.ipAddresses) ? n.ipAddresses.map(String) : [],
        online: Boolean(n.online),
        forcedTags: Array.isArray(n.forcedTags) ? n.forcedTags.map(String) : [],
      };
    });
  }

  async createPreAuthKey(opts: {
    user: string;
    reusable?: boolean;
    ephemeral?: boolean;
    ttlMinutes?: number;
  }): Promise<HeadscalePreAuthKey> {
    const user = await this.ensureUser(opts.user);
    const ttlMinutes = Math.min(Math.max(opts.ttlMinutes ?? 60, 5), 60 * 24 * 30);
    const expiration = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
    const data = await this.request<{ preAuthKey?: Record<string, unknown> }>('/api/v1/preauthkey', {
      method: 'POST',
      body: JSON.stringify({
        user: user.id || user.name,
        reusable: Boolean(opts.reusable),
        ephemeral: Boolean(opts.ephemeral),
        expiration,
        aclTags: [],
      }),
    });
    const k = data.preAuthKey || {};
    return {
      id: String(k.id ?? ''),
      user: user.name,
      key: String(k.key ?? ''),
      expiration: typeof k.expiration === 'string' ? k.expiration : expiration,
      aclTags: Array.isArray(k.aclTags) ? k.aclTags.map(String) : [],
    };
  }

  async setPolicy(policyHuJson: string): Promise<void> {
    await this.request('/api/v1/policy', {
      method: 'PUT',
      body: JSON.stringify({ policy: policyHuJson }),
    });
  }
}
