import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config';
import { EluvixAdminClient, eluvixUserIdFor } from '../eluvix';
import { provisionWatchPairingForUser } from '../orchestrator';
import { compileVoiceMeshAclPolicy } from '../policy';
import { isVoiceAuthorized, signSessionToken, verifySessionToken } from '../session';
import { WatchTalkAdminClient } from '../watchtalk';

describe('VoxNexus config and session isolation', () => {
  it('normalizes localhost:3588 to 127.0.0.1:3588 and checks group membership', () => {
    const cfg = loadConfig({
      VOXNEXUS_ELUVIX_API_URL: 'https://localhost:3588/api/v1/',
      VOXNEXUS_ALLOWED_GROUPS: 'voxnexus-users,voxnexus-admins',
    });
    expect(cfg.eluvixApiUrl).toBe('https://127.0.0.1:3588');
    expect(
      isVoiceAuthorized(
        { username: 'alice', displayName: 'Alice', groups: ['voxnexus-users'], isAdmin: false, authMode: 'ldap' },
        cfg
      )
    ).toBe(true);
    expect(
      isVoiceAuthorized(
        { username: 'bob', displayName: 'Bob', groups: ['other-team'], isAdmin: false, authMode: 'ldap' },
        cfg
      )
    ).toBe(false);
  });

  it('signs and verifies HS256 session tokens', async () => {
    const cfg = loadConfig({ VOXNEXUS_SESSION_SECRET: 'test-session-secret-with-at-least-32-chars' });
    const user = {
      username: 'alice',
      displayName: 'Alice',
      groups: ['voxnexus-operators'],
      isAdmin: false,
      authMode: 'ldap' as const,
    };
    const token = await signSessionToken(user, cfg);
    const verified = await verifySessionToken(token, cfg);
    expect(verified?.username).toBe('alice');
    expect(verified?.groups).toEqual(['voxnexus-operators']);
  });
});

describe('Headscale voice mesh ACL compilation', () => {
  it('compiles LDAP groups into WatchTalk and Eluvix ACL rules', () => {
    const policy = compileVoiceMeshAclPolicy([
      { cn: 'voxnexus-users', dn: 'cn=voxnexus-users', members: ['alice', 'bob'] },
      { cn: 'voxnexus-admins', dn: 'cn=voxnexus-admins', members: ['alice'] },
    ]);
    expect(policy.groups['group:voxnexus-users']).toEqual(['alice@', 'bob@']);
    expect(policy.tagOwners['tag:watchtalk-server']).toEqual(['group:voxnexus-admins']);
    expect(policy.acls).toContainEqual({
      action: 'accept',
      src: ['group:voxnexus-users', 'group:voxnexus-operators'],
      dst: ['tag:watchtalk-server:443,8765'],
    });
    expect(policy.acls).toContainEqual({
      action: 'accept',
      src: ['tag:watchtalk-server'],
      dst: ['tag:eluvix-gateway:3588'],
    });
  });
});

describe('1-step Watch pairing orchestration across Eluvix + WatchTalk', () => {
  it('mints scoped ldap:<user> Eluvix key, creates WatchTalk pairing, and returns QR payload', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/keys') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ object: 'list', data: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/keys') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body.userId).toBe(eluvixUserIdFor('alice'));
        expect(body.scopes).toEqual(['chat', 'audio']);
        return new Response(
          JSON.stringify({
            id: 'key_1',
            label: body.label,
            key: 'elx_alice_secret_key_value',
            userId: body.userId,
            role: 'operator',
            scopes: ['chat', 'audio'],
          }),
          { status: 201 }
        );
      }
      if (url.endsWith('/api/admin/pairings') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body.user_id).toBe('alice');
        expect(body.eluvix_api_key).toBe('elx_alice_secret_key_value');
        expect(body.tailnet_url).toBe('wss://watch.mesh.axonwall.com/ws');
        expect(body.tunnel_url).toBe('wss://watch.axonwall.com/ws');
        expect(body.access_client_id).toBe('axw-edge-id');
        return new Response(
          JSON.stringify({
            code: 'K7M-9P4',
            user_id: 'alice',
            display_name: 'Alice',
            expires_at: '2026-12-08T05:00:00Z',
            ttl_seconds: 300,
          }),
          { status: 201 }
        );
      }
      return new Response('not found', { status: 404 });
    });

    const prevFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as typeof fetch;
    try {
      const cfg = loadConfig({
        VOXNEXUS_ELUVIX_API_URL: 'https://127.0.0.1:3588',
        VOXNEXUS_ELUVIX_ADMIN_KEY: 'elx_admin_master',
        VOXNEXUS_WATCHTALK_API_URL: 'http://127.0.0.1:8765',
        VOXNEXUS_WATCHTALK_ADMIN_TOKEN: 'w'.repeat(44),
        VOXNEXUS_WATCHTALK_TAILNET_WS_URL: 'wss://watch.mesh.axonwall.com/ws',
        VOXNEXUS_WATCHTALK_WAN_WS_URL: 'wss://watch.axonwall.com/ws',
        VOXNEXUS_EDGE_ACCESS_CLIENT_ID: 'axw-edge-id',
        VOXNEXUS_EDGE_ACCESS_CLIENT_SECRET: 'axw-edge-secret',
      });

      const res = await provisionWatchPairingForUser(
        {
          username: 'alice',
          displayName: 'Alice',
          groups: ['voxnexus-users'],
          isAdmin: false,
          authMode: 'ldap',
        },
        {
          tier: 'eluvix/fast-local',
          cfg,
          eluvixClient: new EluvixAdminClient(cfg),
          watchtalkClient: new WatchTalkAdminClient(cfg),
        }
      );

      expect(res.pairing.code).toBe('K7M-9P4');
      expect(res.gatewayHost).toBe('watch.axonwall.com');
      expect(res.eluvixKeyMinted?.id).toBe('key_1');
      expect(res.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
