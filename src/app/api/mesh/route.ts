import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadConfig } from '@/lib/config';
import { EluvixAdminClient } from '@/lib/eluvix';
import { HeadscaleClient } from '@/lib/headscale';
import { LdapDirectoryClient } from '@/lib/ldap';
import { compileVoiceMeshAclPolicy, syncVoiceMeshPolicyToHeadscale } from '@/lib/policy';
import { getSessionUser } from '@/lib/session';
import { WatchTalkAdminClient } from '@/lib/watchtalk';

export const dynamic = 'force-dynamic';

const MeshActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sync_acl') }),
  z.object({
    action: z.literal('set_suspended'),
    userId: z.string().trim().min(1).max(63),
    suspended: z.boolean(),
  }),
]);

export async function GET() {
  const cfg = loadConfig();
  const user = await getSessionUser(cfg);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const wt = new WatchTalkAdminClient(cfg);
  const wtHealth = await wt.health();
  const eluvixStatus = cfg.eluvixAdminKey
    ? await new EluvixAdminClient(cfg).probeGateway(cfg.defaultTier)
    : { reachable: false, url: cfg.eluvixApiUrl, modelCount: 0, error: 'Eluvix admin key unset' };

  let users: Awaited<ReturnType<WatchTalkAdminClient['listUsers']>> = [];
  if (user.isAdmin && cfg.watchtalkAdminToken) {
    try {
      users = await wt.listUsers();
    } catch {
      users = [];
    }
  }

  let headscaleOnline = false;
  let nodeCount = 0;
  if (cfg.headscaleApiKey) {
    try {
      const nodes = await new HeadscaleClient(cfg).listNodes(user.isAdmin ? undefined : user.username);
      headscaleOnline = true;
      nodeCount = nodes.length;
    } catch {
      headscaleOnline = false;
    }
  }

  let policyPreview = compileVoiceMeshAclPolicy([], cfg.adminGroups);
  if (cfg.authMode === 'ldap' && cfg.ldapBindPassword) {
    try {
      const groups = await new LdapDirectoryClient(cfg).listGroups();
      policyPreview = compileVoiceMeshAclPolicy(groups, cfg.adminGroups);
    } catch {
      // keep default preview
    }
  }

  return NextResponse.json(
    {
      pillars: {
        watchtalk: { ok: Boolean(wtHealth), version: wtHealth?.version, commit: wtHealth?.commit },
        eluvix: eluvixStatus,
        headscale: { ok: headscaleOnline, nodeCount, publicUrl: cfg.headscalePublicUrl },
        ldap: { mode: cfg.authMode, configured: Boolean(cfg.ldapBindPassword || cfg.authMode === 'standalone') },
      },
      policyPreview,
      users: user.isAdmin ? users : [],
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: Request) {
  const cfg = loadConfig();
  const user = await getSessionUser(cfg);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!user.isAdmin) return NextResponse.json({ error: 'Admin privileges required' }, { status: 403 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = MeshActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid action' }, { status: 400 });
  }

  try {
    if (parsed.data.action === 'sync_acl') {
      const groups = cfg.authMode === 'ldap' ? await new LdapDirectoryClient(cfg).listGroups() : [];
      const policy = await syncVoiceMeshPolicyToHeadscale(groups, cfg);
      return NextResponse.json({ synced: true, policy }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const updated = await new WatchTalkAdminClient(cfg).upsertUser(parsed.data.userId, {
      suspended: parsed.data.suspended,
    });
    return NextResponse.json({ user: updated }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Mesh operation failed';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
