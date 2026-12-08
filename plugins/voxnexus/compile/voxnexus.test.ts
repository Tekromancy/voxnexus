import { describe, expect, it } from 'vitest';
import { VOXNEXUS_CADDY_PATH, VOXNEXUS_ENV_PATH, WATCHTALK_ENV_PATH, voxnexusHook } from './index';

describe('voxnexus Axonwall plugin compiler', () => {
  it('emits nothing when disabled', () => {
    expect(voxnexusHook.compileFiles?.({ voxnexus: { enabled: false } }).files).toEqual([]);
    expect(voxnexusHook.compileNftRules?.({ voxnexus: { enabled: false } }).rules).toEqual([]);
  });

  it('emits split-horizon Caddy, multi-tenant WatchTalk env, and WAN path allowlist', () => {
    const out = voxnexusHook.compileFiles?.({
      voxnexus: {
        enabled: true,
        portalDomain: 'vox.axonwall.com',
        watchMeshDomain: 'watch.mesh.axonwall.com',
        watchWanDomain: 'watch.axonwall.com',
        eluvixApiUrl: 'https://localhost:3588',
        tlsMode: 'origin-cert',
      },
    });
    expect(out?.files).toHaveLength(3);

    const voxEnv = out?.files.find((f) => f.path === VOXNEXUS_ENV_PATH);
    const wtEnv = out?.files.find((f) => f.path === WATCHTALK_ENV_PATH);
    const caddy = out?.files.find((f) => f.path === VOXNEXUS_CADDY_PATH);

    expect(voxEnv?.fileMode).toBe(0o600);
    expect(voxEnv?.content).toContain('VOXNEXUS_ELUVIX_API_URL=https://127.0.0.1:3588');
    expect(wtEnv?.fileMode).toBe(0o600);
    expect(wtEnv?.content).toContain('WATCHTALK_PROFILE=eluvix');
    expect(wtEnv?.content).toContain('WATCHTALK_TENANTS_DIR=/var/lib/watchtalk/tenants');
    expect(caddy?.content).toContain('watch.axonwall.com {');
    expect(caddy?.content).toContain('@watch_wire path /ws /voices /voices/*');
    expect(caddy?.content).toContain('import /etc/axonwall/voxnexus/edge-access.caddy');
    expect(caddy?.content).toContain('@mesh_or_lan remote_ip 100.64.0.0/10');
  });
});
