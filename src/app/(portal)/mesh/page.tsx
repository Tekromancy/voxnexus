'use client';

import { useEffect, useState } from 'react';
import { Network, RefreshCw } from 'lucide-react';

interface MeshView {
  pillars: {
    watchtalk: { ok: boolean; version?: string };
    eluvix: { reachable: boolean; modelCount: number };
    headscale: { ok: boolean; nodeCount: number; publicUrl: string };
    ldap: { mode: string; configured: boolean };
  };
  policyPreview: unknown;
  users: Array<{ user_id: string; display_name: string; suspended: boolean; device_count: number; active_sessions: number; eluvix_tier: string }>;
}

export default function MeshPage() {
  const [data, setData] = useState<MeshView | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const res = await fetch('/api/mesh');
    if (res.ok) setData(await res.json());
  }

  useEffect(() => {
    load().catch(() => undefined);
  }, []);

  async function syncAcl() {
    setMsg('');
    const res = await fetch('/api/mesh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_acl' }),
    });
    const d = await res.json();
    setMsg(res.ok ? 'Compiled LDAP groups and pushed Headscale voice ACLs.' : d.error || 'ACL sync failed');
  }

  async function toggleSuspend(userId: string, suspended: boolean) {
    const res = await fetch('/api/mesh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set_suspended', userId, suspended }),
    });
    if (res.ok) await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-mono font-bold text-slate-100 flex items-center gap-2.5">
            <Network className="h-6 w-6 text-emerald-400" />
            Headscale Mesh &amp; Axonwall Edge
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            4-pillar connectivity status across WatchTalk, Eluvix Switchyard, Headscale Mesh, and Axonwall OpenLDAP.
          </p>
        </div>
        <button
          type="button"
          onClick={syncAcl}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Sync Headscale ACLs
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-xs font-mono text-cyan-200">
          {msg}
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
        <PillarCard title="WatchTalk Server" ok={Boolean(data?.pillars.watchtalk.ok)} detail={data?.pillars.watchtalk.version || 'offline'} />
        <PillarCard title="Eluvix Switchyard" ok={Boolean(data?.pillars.eluvix.reachable)} detail={`${data?.pillars.eluvix.modelCount ?? 0} models`} />
        <PillarCard title="Headscale Mesh" ok={Boolean(data?.pillars.headscale.ok)} detail={`${data?.pillars.headscale.nodeCount ?? 0} nodes`} />
        <PillarCard title="Axonwall LDAP" ok={Boolean(data?.pillars.ldap.configured)} detail={data?.pillars.ldap.mode || 'ldap'} />
      </div>

      {data && data.users.length > 0 && (
        <div className="rounded-2xl bg-[#0c111d] border border-slate-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-800 font-mono text-sm font-semibold text-slate-200">
            Voice Fleet (Admin)
          </div>
          <div className="divide-y divide-slate-800/80">
            {data.users.map((u) => (
              <div key={u.user_id} className="px-5 py-3 flex items-center justify-between text-xs font-mono">
                <div>
                  <span className="text-slate-100 font-semibold">{u.display_name}</span>{' '}
                  <span className="text-slate-500">(@{u.user_id}) • {u.device_count} watches • {u.active_sessions} live</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSuspend(u.user_id, !u.suspended)}
                  className="px-2.5 py-1 rounded border border-slate-700 hover:border-amber-400/50 text-slate-300 cursor-pointer"
                >
                  {u.suspended ? 'Unsuspend' : 'Suspend'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {data?.policyPreview != null && (
        <pre className="rounded-2xl bg-slate-950 border border-slate-800 p-4 text-[11px] font-mono text-cyan-200 overflow-x-auto">
          {JSON.stringify(data.policyPreview, null, 2)}
        </pre>
      )}
    </div>
  );
}

function PillarCard({ title, ok, detail }: { title: string; ok: boolean; detail: string }) {
  return (
    <div className="rounded-xl bg-[#0c111d] border border-slate-800 p-4 space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-slate-300 font-semibold">{title}</span>
        <span className={`h-2.5 w-2.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />
      </div>
      <div className="text-slate-500">{detail}</div>
    </div>
  );
}
