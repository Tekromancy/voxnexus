import { NextResponse } from 'next/server';
import { buildSessionCookieOptions, SESSION_COOKIE_NAME } from '@/lib/session';

export async function POST() {
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  const opts = buildSessionCookieOptions();
  res.cookies.set(SESSION_COOKIE_NAME, '', { ...opts, maxAge: 0 });
  return res;
}
