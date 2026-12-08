import { NextResponse } from 'next/server';
import { getPublicConfig, loadConfig } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const cfg = loadConfig();
  return NextResponse.json(getPublicConfig(cfg), { headers: { 'Cache-Control': 'no-store' } });
}
