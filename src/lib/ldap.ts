import { Client } from 'ldapts';
import { loadConfig, type VoxNexusConfig } from './config';

export interface LdapUserRecord {
  username: string;
  dn: string;
  displayName: string;
  email?: string;
  groups: string[];
}

export interface LdapGroupRecord {
  cn: string;
  dn: string;
  gidNumber?: number;
  members: string[];
}

const VALID_LDAP_IDENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/;

export function assertValidLdapIdent(value: string, label: string): string {
  const clean = value.trim();
  if (!VALID_LDAP_IDENT_RE.test(clean)) {
    throw new Error(`Invalid ${label}: must match [a-zA-Z0-9._-] (1-63 chars)`);
  }
  return clean;
}

export function escapeLdapFilterValue(value: string): string {
  return value.replace(/[\0()*\\]/g, (ch) => `\\${ch.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

function asStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v));
  if (typeof val === 'string' && val.length > 0) return [val];
  if (Buffer.isBuffer(val)) return [val.toString('utf8')];
  return [];
}

export class LdapDirectoryClient {
  private readonly cfg: VoxNexusConfig;

  constructor(cfg: VoxNexusConfig = loadConfig()) {
    this.cfg = cfg;
  }

  private createClient(): Client {
    return new Client({
      url: this.cfg.ldapUrl,
      timeout: 8000,
      connectTimeout: 5000,
    });
  }

  private async withServiceBind<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const client = this.createClient();
    try {
      if (this.cfg.ldapBindDn && this.cfg.ldapBindPassword) {
        await client.bind(this.cfg.ldapBindDn, this.cfg.ldapBindPassword);
      }
      return await fn(client);
    } finally {
      await client.unbind().catch(() => undefined);
    }
  }

  async authenticate(rawUsername: string, password: string): Promise<LdapUserRecord | null> {
    if (!password) return null;
    const username = assertValidLdapIdent(rawUsername, 'username');
    const userDn = `uid=${username},${this.cfg.ldapUsersOu}`;

    const userClient = this.createClient();
    try {
      await userClient.bind(userDn, password);
    } catch {
      return null;
    } finally {
      await userClient.unbind().catch(() => undefined);
    }

    return this.withServiceBind(async (client) => {
      const { searchEntries } = await client.search(this.cfg.ldapUsersOu, {
        scope: 'sub',
        filter: `(uid=${escapeLdapFilterValue(username)})`,
        attributes: ['uid', 'cn', 'displayName', 'mail'],
      });
      const entry = searchEntries[0];
      const displayName =
        asStringArray(entry?.displayName)[0] ||
        asStringArray(entry?.cn)[0] ||
        username;
      const email = asStringArray(entry?.mail)[0];
      const { searchEntries: groupEntries } = await client.search(this.cfg.ldapGroupsOu, {
        scope: 'sub',
        filter: `(&(objectClass=posixGroup)(memberUid=${escapeLdapFilterValue(username)}))`,
        attributes: ['cn'],
      });
      const groups = groupEntries.map((e) => String(e.cn || '').trim()).filter(Boolean).sort();
      return { username, dn: userDn, displayName, email, groups };
    });
  }

  async listGroups(): Promise<LdapGroupRecord[]> {
    return this.withServiceBind(async (client) => {
      const { searchEntries } = await client.search(this.cfg.ldapGroupsOu, {
        scope: 'sub',
        filter: '(objectClass=posixGroup)',
        attributes: ['cn', 'gidNumber', 'memberUid'],
      });
      return searchEntries
        .map((e) => ({
          cn: String(e.cn || ''),
          dn: String(e.dn || ''),
          gidNumber: e.gidNumber ? Number.parseInt(String(e.gidNumber), 10) : undefined,
          members: asStringArray(e.memberUid).sort(),
        }))
        .filter((g) => g.cn.length > 0)
        .sort((a, b) => a.cn.localeCompare(b.cn));
    });
  }
}
