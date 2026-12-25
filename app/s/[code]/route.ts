import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { createRateLimiter, clientIp } from '@/lib/request-security'
import { signDestination } from '@/lib/signs'
import { publicOrigin } from '@/lib/public-origin'
export const dynamic = 'force-dynamic'
const limited = createRateLimiter(120, 60_000)
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const headers = { 'Cache-Control': 'no-store' }
  if (limited(clientIp(request))) return new Response('Please wait a minute and tap or scan again.', { status: 429, headers: { ...headers, 'Retry-After': '60' } })
  const missing = () => new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign unavailable</title><main><h1>This menu sign is unavailable</h1><p>Please ask a staff member for the current menu.</p></main></html>', { status: 404, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
  const { code } = await params
  if (!/^[A-Za-z0-9_-]{10}$/.test(code)) return missing()
  try {
    const { data, error } = await supabaseAdmin().rpc('sign_resolve', { p_code: code })
    if (error) throw error
    if (!data) return missing()
    return NextResponse.redirect(new URL(signDestination(data, new URL(request.url).searchParams.get('src')), publicOrigin()), { status: 302, headers })
  } catch { return new Response('The menu is temporarily unavailable. Please try again.', { status: 503, headers }) }
}
