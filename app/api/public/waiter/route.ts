import { NextResponse } from 'next/server'
import { rejectUnsafeRequest } from '@/lib/menu-api'
import { readJsonBody } from '@/lib/request-security'
import { UUID } from '@/lib/pos'
import { supabaseAdmin } from '@/lib/supabase'
import { accessToken, scanSlug, tableIpHash, tableResponse, tokenHash } from '@/lib/table-access-server'

export async function POST(request: Request) {
  const unsafe = rejectUnsafeRequest(request, false, 1024)
  if (unsafe) return unsafe
  const body = await readJsonBody(request, 1024)
  if (!body || typeof body.slug !== 'string' || !scanSlug.test(body.slug) || body.slug.length > 50 ||
      !['status', 'call', 'water', 'bill'].includes(body.action) || ['table','order','visit','previous'].some(key =>
        body[key] != null && (typeof body[key] !== 'string' || !UUID.test(body[key])))) {
    return NextResponse.json({ error: 'Invalid table request.' }, { status: 400 })
  }
  try {
    const { data, error } = await supabaseAdmin().rpc('guest_waiter_call', {
      p_slug: body.slug, p_scan: body.table ?? null, p_order: body.order ?? null,
      p_hash: tokenHash(accessToken(request, body.slug)), p_ip: tableIpHash(request),
      p_action: body.action, p_visit: body.visit ?? null, p_previous: body.previous ?? null,
    })
    return tableResponse(data, error)
  } catch { return tableResponse(null, {}) }
}
