import { Shield } from 'lucide-react';
import { getSessionUser } from '@/lib/session';

export default async function AccountPage() {
  const user = await getSessionUser();
  if (!user) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-mono font-bold text-slate-100 flex items-center gap-2.5">
          <Shield className="h-6 w-6 text-cyan-400" />
          Identity &amp; Workspace Policy
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Authenticated session identity bound to your isolated WatchTalk workspace and Eluvix memory namespace.
        </p>
      </div>

      <div className="rounded-2xl bg-[#0c111d] border border-slate-800 p-5 space-y-3 font-mono text-xs">
        <div><span className="text-slate-500">Username:</span> <span className="text-slate-100">{user.username}</span></div>
        <div><span className="text-slate-500">Display Name:</span> <span className="text-slate-100">{user.displayName}</span></div>
        <div><span className="text-slate-500">Auth Mode:</span> <span className="text-slate-100">{user.authMode}</span></div>
        <div><span className="text-slate-500">Role:</span> <span className="text-cyan-300">{user.isAdmin ? 'Admin' : 'Operator'}</span></div>
        <div>
          <span className="text-slate-500">LDAP Groups:</span>{' '}
          <span className="text-slate-200">{user.groups.length > 0 ? user.groups.join(', ') : 'none'}</span>
        </div>
      </div>
    </div>
  );
}
