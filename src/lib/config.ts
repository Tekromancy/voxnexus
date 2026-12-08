import fs from 'node:fs';
import { z } from 'zod';

function readSecretFromEnvOrFile(envVal: string | undefined, filePath: string | undefined): string {
  if (envVal && envVal.trim()) return envVal.trim();
  if (filePath && filePath.trim()) {
    try {
      return fs.readFileSync(filePath.trim(), 'utf8').trim();
    } catch {
      return '';
    }
  }
  return '';
}

export function normalizeEluvixUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '').replace(/\/api\/v1$/i, '');
  return cleaned.replace(/^(https?:\/\/)localhost(?=(?::\d+)?(?:\/|$))/i, '$1127.0.0.1');
}

export const AuthModeSchema = z.enum(['ldap', 'standalone']);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const ELUVIX_TIERS = [
  'auto',
  'eluvix/fast-local',
  'eluvix/code-specialist',
  'eluvix/heavy-reasoning',
  'eluvix/frontier-verified',
] as const;

export interface VoxNexusConfig {
  portalName: string;
  publicUrl: string;
  headscalePublicUrl: string;
  headscaleApiUrl: string;
  headscaleApiKey: string;
  headscalePolicyPath: string;
  watchtalkApiUrl: string;
  watchtalkAdminToken: string;
  watchtalkTailnetWsUrl: string;
  watchtalkWanWsUrl: string;
  eluvixApiUrl: string;
  eluvixAdminKey: string;
  defaultTier: string;
  defaultDailySpendUsd: number;
  edgeAccessClientId: string;
  edgeAccessClientSecret: string;
  authMode: AuthMode;
  ldapUrl: string;
  ldapBaseDn: string;
  ldapUsersOu: string;
  ldapGroupsOu: string;
  ldapBindDn: string;
  ldapBindPassword: string;
  adminGroups: string[];
  allowedGroups: string[];
  sessionSecret: string;
  sessionTtlSeconds: number;
  standaloneAdminUser: string;
  standaloneAdminPassword: string;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): VoxNexusConfig {
  const publicUrl = (env.VOXNEXUS_PUBLIC_URL || 'http://127.0.0.1:3110').replace(/\/+$/, '');
  const headscalePublicUrl = (env.VOXNEXUS_HEADSCALE_PUBLIC_URL || 'https://mesh.axonwall.local').replace(/\/+$/, '');
  const headscaleApiUrl = (env.VOXNEXUS_HEADSCALE_API_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const headscaleApiKey = readSecretFromEnvOrFile(
    env.VOXNEXUS_HEADSCALE_API_KEY,
    env.VOXNEXUS_HEADSCALE_API_KEY_FILE
  );

  const authModeParsed = AuthModeSchema.safeParse((env.VOXNEXUS_AUTH_MODE || 'ldap').toLowerCase());
  const authMode: AuthMode = authModeParsed.success ? authModeParsed.data : 'ldap';
  const ldapBaseDn = (env.VOXNEXUS_LDAP_BASE_DN || 'dc=axonwall,dc=local').trim();

  const adminGroups = (env.VOXNEXUS_ADMIN_GROUPS || 'voxnexus-admins,axonwall-admins,admins')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const allowedGroups = (env.VOXNEXUS_ALLOWED_GROUPS || 'voxnexus-users,voxnexus-operators,voxnexus-admins,axonwall-admins,admins')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const spendRaw = Number.parseFloat(env.VOXNEXUS_DEFAULT_DAILY_SPEND_USD || '5');
  const defaultDailySpendUsd = Number.isFinite(spendRaw) && spendRaw >= 0 ? spendRaw : 5;
  const sessionTtlRaw = Number.parseInt(env.VOXNEXUS_SESSION_TTL_SECONDS || '43200', 10);
  const sessionTtlSeconds = Number.isFinite(sessionTtlRaw) && sessionTtlRaw >= 300 ? sessionTtlRaw : 43200;

  return {
    portalName: (env.VOXNEXUS_PORTAL_NAME || 'VoxNexus').trim(),
    publicUrl,
    headscalePublicUrl,
    headscaleApiUrl,
    headscaleApiKey,
    headscalePolicyPath: (env.VOXNEXUS_HEADSCALE_POLICY_PATH || '/etc/headscale/acl.hujson').trim(),
    watchtalkApiUrl: (env.VOXNEXUS_WATCHTALK_API_URL || 'http://127.0.0.1:8765').replace(/\/+$/, ''),
    watchtalkAdminToken: readSecretFromEnvOrFile(
      env.VOXNEXUS_WATCHTALK_ADMIN_TOKEN,
      env.VOXNEXUS_WATCHTALK_ADMIN_TOKEN_FILE
    ),
    watchtalkTailnetWsUrl: (env.VOXNEXUS_WATCHTALK_TAILNET_WS_URL || 'wss://watch.mesh.axonwall.local/ws').trim(),
    watchtalkWanWsUrl: (env.VOXNEXUS_WATCHTALK_WAN_WS_URL || 'wss://watch.axonwall.local/ws').trim(),
    eluvixApiUrl: normalizeEluvixUrl(env.VOXNEXUS_ELUVIX_API_URL || 'https://127.0.0.1:3588'),
    eluvixAdminKey: readSecretFromEnvOrFile(
      env.VOXNEXUS_ELUVIX_ADMIN_KEY,
      env.VOXNEXUS_ELUVIX_ADMIN_KEY_FILE
    ),
    defaultTier: (env.VOXNEXUS_DEFAULT_TIER || 'auto').trim(),
    defaultDailySpendUsd,
    edgeAccessClientId: readSecretFromEnvOrFile(
      env.VOXNEXUS_EDGE_ACCESS_CLIENT_ID,
      env.VOXNEXUS_EDGE_ACCESS_CLIENT_ID_FILE
    ),
    edgeAccessClientSecret: readSecretFromEnvOrFile(
      env.VOXNEXUS_EDGE_ACCESS_CLIENT_SECRET,
      env.VOXNEXUS_EDGE_ACCESS_CLIENT_SECRET_FILE
    ),
    authMode,
    ldapUrl: (env.VOXNEXUS_LDAP_URL || 'ldap://127.0.0.1:389').trim(),
    ldapBaseDn,
    ldapUsersOu: (env.VOXNEXUS_LDAP_USERS_OU || `ou=users,${ldapBaseDn}`).trim(),
    ldapGroupsOu: (env.VOXNEXUS_LDAP_GROUPS_OU || `ou=groups,${ldapBaseDn}`).trim(),
    ldapBindDn: (env.VOXNEXUS_LDAP_BIND_DN || `cn=voxnexus,ou=services,${ldapBaseDn}`).trim(),
    ldapBindPassword: readSecretFromEnvOrFile(
      env.VOXNEXUS_LDAP_BIND_PASSWORD,
      env.VOXNEXUS_LDAP_BIND_PASSWORD_FILE
    ),
    adminGroups,
    allowedGroups,
    sessionSecret: readSecretFromEnvOrFile(
      env.VOXNEXUS_SESSION_SECRET,
      env.VOXNEXUS_SESSION_SECRET_FILE
    ),
    sessionTtlSeconds,
    standaloneAdminUser: (env.VOXNEXUS_STANDALONE_ADMIN_USER || 'admin').trim(),
    standaloneAdminPassword: readSecretFromEnvOrFile(
      env.VOXNEXUS_STANDALONE_ADMIN_PASSWORD,
      env.VOXNEXUS_STANDALONE_ADMIN_PASSWORD_FILE
    ),
  };
}

export function getPublicConfig(cfg: VoxNexusConfig = loadConfig()) {
  return {
    portalName: cfg.portalName,
    publicUrl: cfg.publicUrl,
    headscalePublicUrl: cfg.headscalePublicUrl,
    watchtalkTailnetWsUrl: cfg.watchtalkTailnetWsUrl,
    watchtalkWanWsUrl: cfg.watchtalkWanWsUrl,
    defaultTier: cfg.defaultTier,
    tiers: [...ELUVIX_TIERS],
    authMode: cfg.authMode,
  };
}
