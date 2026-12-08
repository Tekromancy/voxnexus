/**
 * VoxNexus Axonwall plugin compiler hook.
 *
 * Emits:
 * 1. /etc/axonwall/voxnexus/voxnexus.env (0600) for the Next.js portal
 * 2. /etc/axonwall/voxnexus/watchtalk.env (0600) for multi-tenant watchtalk-server + Eluvix profile
 * 3. /etc/axonwall/caddy.d/voxnexus.caddy (0644) with split-horizon mesh + fail-closed WAN edge routing
 * 4. Optional WAN TCP/443 nftables accept rule when exposeWatchWanEdge or exposePortalWanHttps is enabled
 */

type DesiredState = Record<string, unknown> & {
  voxnexus?: {
    enabled?: boolean;
    portalDomain?: string;
    watchMeshDomain?: string;
    watchWanDomain?: string;
    headscalePublicUrl?: string;
    headscaleApiUrl?: string;
    eluvixApiUrl?: string;
    portalListenPort?: number;
    watchtalkPort?: number;
    defaultTier?: string;
    tlsMode?: 'acme' | 'origin-cert';
    tlsCertPath?: string;
    tlsKeyPath?: string;
    exposePortalWanHttps?: boolean;
    exposeWatchWanEdge?: boolean;
    requireEdgeAccessHeaders?: boolean;
  };
};

interface NftRulesContribution {
  sets: string[];
  rules: string[];
  allowPorts?: Array<{ dev: string; port: number; safeZoneName: string }>;
}

interface CompileFile {
  path: string;
  content: string;
  fileMode: number;
}

interface NftHookFiles {
  files: CompileFile[];
  reloadServices?: string[];
  warnings?: string[];
}

interface NftHookContext {
  warnings?: string[];
  ifDeviceMap?: Map<string, string>;
  lanExpr?: string;
}

interface NftPluginHook {
  pluginId: string;
  source: { repo: string; url?: string; ref?: string; official: boolean };
  compileNftRules?: (state: DesiredState, ctx?: NftHookContext) => NftRulesContribution;
  compileFiles?: (state: DesiredState, ctx?: NftHookContext) => NftHookFiles;
}

const EMPTY_NFT: NftRulesContribution = { sets: [], rules: [] };
const EMPTY_FILES: NftHookFiles = { files: [] };

export const VOXNEXUS_ENV_PATH = '/etc/axonwall/voxnexus/voxnexus.env';
export const WATCHTALK_ENV_PATH = '/etc/axonwall/voxnexus/watchtalk.env';
export const VOXNEXUS_CADDY_PATH = '/etc/axonwall/caddy.d/voxnexus.caddy';

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const TIERS = new Set([
  'auto',
  'eluvix/fast-local',
  'eluvix/code-specialist',
  'eluvix/heavy-reasoning',
  'eluvix/frontier-verified',
]);

export function sanitizeDomain(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (DOMAIN_RE.test(cleaned)) return cleaned;
  return fallback;
}

export function sanitizeUrl(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw ?? '').trim().replace(/[\r\n]/g, '');
  if (/^https?:\/\/[^\s'"]+$/.test(cleaned)) {
    return cleaned.replace(/\/+$/, '').replace(/^(https?:\/\/)localhost(?=(?::\d+)?(?:\/|$))/i, '$1127.0.0.1');
  }
  return fallback;
}

export function sanitizePath(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw ?? '').trim();
  if (/^\/[a-zA-Z0-9._/-]+$/.test(cleaned) && !cleaned.includes('..')) return cleaned;
  return fallback;
}

function clampPort(raw: number | undefined, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 1024 && raw <= 65535
    ? Math.trunc(raw)
    : fallback;
}

export const voxnexusHook: NftPluginHook = {
  pluginId: 'voxnexus',
  source: {
    repo: 'Tekromancy/voxnexus',
    url: 'https://github.com/Tekromancy/voxnexus',
    official: false,
  },
  compileNftRules(state) {
    const cfg = state.voxnexus;
    if (!cfg?.enabled) return EMPTY_NFT;
    if (cfg.exposeWatchWanEdge === false && cfg.exposePortalWanHttps !== true) return EMPTY_NFT;
    return {
      sets: [],
      rules: ['tcp dport 443 accept comment "voxnexus-edge-https"'],
    };
  },
  compileFiles(state) {
    const cfg = state.voxnexus;
    if (!cfg?.enabled) return EMPTY_FILES;

    const portalDomain = sanitizeDomain(cfg.portalDomain, 'vox.axonwall.local');
    const watchMeshDomain = sanitizeDomain(cfg.watchMeshDomain, 'watch.mesh.axonwall.local');
    const watchWanDomain = sanitizeDomain(cfg.watchWanDomain, 'watch.axonwall.local');
    const portalPort = clampPort(cfg.portalListenPort, 3110);
    const watchtalkPort = clampPort(cfg.watchtalkPort, 8765);
    const headscalePublicUrl = sanitizeUrl(cfg.headscalePublicUrl, 'https://mesh.axonwall.local');
    const headscaleApiUrl = sanitizeUrl(cfg.headscaleApiUrl, 'http://127.0.0.1:8080');
    const eluvixApiUrl = sanitizeUrl(cfg.eluvixApiUrl, 'https://127.0.0.1:3588');
    const defaultTier = cfg.defaultTier && TIERS.has(cfg.defaultTier) ? cfg.defaultTier : 'auto';
    const tlsMode = cfg.tlsMode === 'origin-cert' ? 'origin-cert' : 'acme';
    const tlsCertPath = sanitizePath(cfg.tlsCertPath, '/etc/axonwall/certs/voxnexus-origin.crt');
    const tlsKeyPath = sanitizePath(cfg.tlsKeyPath, '/etc/axonwall/certs/voxnexus-origin.key');
    const tlsLine = tlsMode === 'origin-cert' ? `\ttls ${tlsCertPath} ${tlsKeyPath}` : '';

    const voxEnv = [
      '# Managed by Axonwall VoxNexus plugin — do not edit by hand.',
      `PORT=${portalPort}`,
      'HOSTNAME=127.0.0.1',
      `VOXNEXUS_PUBLIC_URL=https://${portalDomain}`,
      `VOXNEXUS_HEADSCALE_PUBLIC_URL=${headscalePublicUrl}`,
      `VOXNEXUS_HEADSCALE_API_URL=${headscaleApiUrl}`,
      'VOXNEXUS_HEADSCALE_API_KEY_FILE=/etc/axonwall/voxnexus/headscale-api.key',
      `VOXNEXUS_WATCHTALK_API_URL=http://127.0.0.1:${watchtalkPort}`,
      'VOXNEXUS_WATCHTALK_ADMIN_TOKEN_FILE=/etc/axonwall/voxnexus/watchtalk-admin.token',
      `VOXNEXUS_WATCHTALK_TAILNET_WS_URL=wss://${watchMeshDomain}/ws`,
      `VOXNEXUS_WATCHTALK_WAN_WS_URL=wss://${watchWanDomain}/ws`,
      `VOXNEXUS_ELUVIX_API_URL=${eluvixApiUrl}`,
      'VOXNEXUS_ELUVIX_ADMIN_KEY_FILE=/etc/axonwall/voxnexus/eluvix-admin.key',
      `VOXNEXUS_DEFAULT_TIER=${defaultTier}`,
      'VOXNEXUS_EDGE_ACCESS_CLIENT_ID_FILE=/etc/axonwall/voxnexus/edge-access.id',
      'VOXNEXUS_EDGE_ACCESS_CLIENT_SECRET_FILE=/etc/axonwall/voxnexus/edge-access.secret',
      'VOXNEXUS_AUTH_MODE=ldap',
      'VOXNEXUS_LDAP_URL=ldap://127.0.0.1:389',
      'VOXNEXUS_LDAP_BIND_PASSWORD_FILE=/etc/axonwall/voxnexus/ldap-bind.secret',
      'VOXNEXUS_SESSION_SECRET_FILE=/etc/axonwall/voxnexus/session.secret',
      'VOXNEXUS_HEADSCALE_POLICY_PATH=/etc/headscale/acl.hujson',
      '',
    ].join('\n');

    const wtEnv = [
      '# Managed by Axonwall VoxNexus plugin — do not edit by hand.',
      'WATCHTALK_PROFILE=eluvix',
      'WATCHTALK_HOST=127.0.0.1',
      `WATCHTALK_PORT=${watchtalkPort}`,
      `WATCHTALK_ELUVIX_URL=${eluvixApiUrl}`,
      'WATCHTALK_TENANTS_DIR=/var/lib/watchtalk/tenants',
      'WATCHTALK_ADMIN_TOKEN_FILE=/etc/axonwall/voxnexus/watchtalk-admin.token',
      'WATCHTALK_AUDIO_CODECS=opus,pcm_s16le',
      '',
    ].join('\n');

    const caddyLines: string[] = ['# Managed by Axonwall VoxNexus plugin'];

    // 1. Portal vhost (restricted to Tailscale/Headscale + RFC1918 LAN unless exposePortalWanHttps is true)
    caddyLines.push(`${portalDomain} {`);
    if (tlsLine) caddyLines.push(tlsLine);
    if (cfg.exposePortalWanHttps !== true) {
      caddyLines.push('\t@mesh_or_lan remote_ip 100.64.0.0/10 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.1 ::1');
      caddyLines.push('\thandle @mesh_or_lan {');
      caddyLines.push(`\t\treverse_proxy 127.0.0.1:${portalPort}`);
      caddyLines.push('\t}');
      caddyLines.push('\thandle {');
      caddyLines.push('\t\trespond 403');
      caddyLines.push('\t}');
    } else {
      caddyLines.push(`\treverse_proxy 127.0.0.1:${portalPort}`);
    }
    caddyLines.push('}', '');

    // 2. Mesh Watch vhost (full Headscale access)
    caddyLines.push(`${watchMeshDomain} {`);
    if (tlsLine) caddyLines.push(tlsLine);
    caddyLines.push('\t@headscale_mesh remote_ip 100.64.0.0/10 127.0.0.1 ::1');
    caddyLines.push('\thandle @headscale_mesh {');
    caddyLines.push(`\t\treverse_proxy 127.0.0.1:${watchtalkPort} {`);
    caddyLines.push('\t\t\theader_up X-Real-IP {remote_host}');
    caddyLines.push('\t\t}');
    caddyLines.push('\t}');
    caddyLines.push('\thandle {');
    caddyLines.push('\t\trespond 403');
    caddyLines.push('\t}');
    caddyLines.push('}', '');

    // 3. WAN Edge Watch vhost (strict Watch wire endpoints + /pair; drops /settings, /chat, /api/dashboard, /api/admin)
    if (cfg.exposeWatchWanEdge !== false) {
      caddyLines.push(`${watchWanDomain} {`);
      if (tlsLine) caddyLines.push(tlsLine);
      caddyLines.push('\t@pair_endpoint path /pair');
      caddyLines.push('\thandle @pair_endpoint {');
      caddyLines.push(`\t\treverse_proxy 127.0.0.1:${watchtalkPort} {`);
      caddyLines.push('\t\t\theader_up X-Real-IP {remote_host}');
      caddyLines.push('\t\t}');
      caddyLines.push('\t}');
      caddyLines.push('\t@watch_wire path /ws /voices /voices/* /voicemail /voicemail/* /voicemails /push/voip /push/alert /calls/*/missed');
      caddyLines.push('\thandle @watch_wire {');
      if (cfg.requireEdgeAccessHeaders !== false) {
        caddyLines.push('\t\timport /etc/axonwall/voxnexus/edge-access.caddy');
      }
      caddyLines.push(`\t\treverse_proxy 127.0.0.1:${watchtalkPort} {`);
      caddyLines.push('\t\t\theader_up X-Real-IP {remote_host}');
      caddyLines.push('\t\t}');
      caddyLines.push('\t}');
      caddyLines.push('\thandle {');
      caddyLines.push('\t\trespond 403');
      caddyLines.push('\t}');
      caddyLines.push('}', '');
    }

    return {
      files: [
        { path: VOXNEXUS_ENV_PATH, content: voxEnv, fileMode: 0o600 },
        { path: WATCHTALK_ENV_PATH, content: wtEnv, fileMode: 0o600 },
        { path: VOXNEXUS_CADDY_PATH, content: caddyLines.join('\n'), fileMode: 0o644 },
      ],
      reloadServices: ['voxnexus.service', 'watchtalk-server.service', 'caddy.service'],
    };
  },
};
