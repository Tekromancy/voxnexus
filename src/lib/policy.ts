import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, type VoxNexusConfig } from './config';
import { HeadscaleClient } from './headscale';
import type { LdapGroupRecord } from './ldap';

export interface CompiledVoiceMeshPolicy {
  groups: Record<string, string[]>;
  tagOwners: Record<string, string[]>;
  acls: Array<{
    action: 'accept';
    src: string[];
    dst: string[];
  }>;
}

/**
 * Compiles Axonwall OpenLDAP posixGroup memberships into deterministic Headscale ACLs
 * governing WatchTalk voice ingress (`tag:watchtalk-server`) and Eluvix gateway access.
 */
export function compileVoiceMeshAclPolicy(
  ldapGroups: LdapGroupRecord[],
  adminGroups: string[] = ['voxnexus-admins', 'axonwall-admins']
): CompiledVoiceMeshPolicy {
  const groups: Record<string, string[]> = {};
  for (const g of ldapGroups) {
    const key = `group:${g.cn.toLowerCase()}`;
    groups[key] = Array.from(
      new Set(
        g.members
          .map((m) => m.trim().toLowerCase())
          .filter(Boolean)
          .map((m) => (m.includes('@') ? m : `${m}@`))
      )
    ).sort();
  }

  const adminGroupKeys = adminGroups
    .map((g) => `group:${g.toLowerCase()}`)
    .filter((k) => k in groups);
  const ownerRef = adminGroupKeys.length > 0 ? adminGroupKeys : ['autogroup:admin'];

  const tagOwners: Record<string, string[]> = {
    'tag:watchtalk-server': ownerRef,
    'tag:eluvix-gateway': ownerRef,
    'tag:axonwall-router': ownerRef,
    'tag:quarantined': ownerRef,
  };

  const acls: CompiledVoiceMeshPolicy['acls'] = [
    {
      action: 'accept',
      src: ['autogroup:member'],
      dst: ['autogroup:self:*'],
    },
    {
      action: 'accept',
      src: ['group:voxnexus-users', 'group:voxnexus-operators'],
      dst: ['tag:watchtalk-server:443,8765'],
    },
    {
      action: 'accept',
      src: ['tag:watchtalk-server'],
      dst: ['tag:eluvix-gateway:3588'],
    },
  ];

  if (adminGroupKeys.length > 0) {
    acls.push({
      action: 'accept',
      src: adminGroupKeys,
      dst: ['tag:watchtalk-server:*', 'tag:eluvix-gateway:3588'],
    });
  }

  return { groups, tagOwners, acls };
}

export async function syncVoiceMeshPolicyToHeadscale(
  ldapGroups: LdapGroupRecord[],
  cfg: VoxNexusConfig = loadConfig()
): Promise<CompiledVoiceMeshPolicy> {
  const compiled = compileVoiceMeshAclPolicy(ldapGroups, cfg.adminGroups);
  const jsonText = JSON.stringify(compiled, null, 2) + '\n';

  if (cfg.headscaleApiKey) {
    const hs = new HeadscaleClient(cfg);
    await hs.setPolicy(jsonText);
  }

  if (cfg.headscalePolicyPath) {
    try {
      await fs.mkdir(path.dirname(cfg.headscalePolicyPath), { recursive: true, mode: 0o755 });
      await fs.writeFile(cfg.headscalePolicyPath, jsonText, { mode: 0o640 });
    } catch {
      // Non-fatal if managed remotely over Headscale REST API
    }
  }

  return compiled;
}
