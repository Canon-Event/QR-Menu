import { NextResponse } from 'next/server'
import { getOwnedRestaurant, rejectUnsafeRequest } from '@/lib/menu-api'
import { readJsonBody } from '@/lib/request-security'
import { publicOrigin } from '@/lib/public-origin'
import { UUID } from '@/lib/pos'
export const dynamic = 'force-dynamic'
async function run(action: string, data: Record<string, unknown> = {}) {
  const auth = await getOwnedRestaurant('digital_menu'); if ('error' in auth) return auth.error
  try {
    const baseUrl = publicOrigin()
    const result = await auth.supabase.rpc('signs_manage', { p_restaurant_id: auth.restaurantId, p_action: action, p_data: data })
    if (result.error) return NextResponse.json({ error: 'Could not update signs. Check your access and NFC migration.' }, { status: result.error.code === '42501' ? 403 : 503 })
    return NextResponse.json({ signs: result.data, baseUrl }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch { return NextResponse.json({ error: 'Signs are unavailable. Check the public base URL configuration.' }, { status: 503 }) }
}
export async function GET() { return run('state') }
export async function POST(request: Request) {
  const unsafe = rejectUnsafeRequest(request); if (unsafe) return unsafe
  const body = await readJsonBody(request)
  if (!body || !['bulk','update','regenerate'].includes(body.action)) return NextResponse.json({ error: 'Invalid sign action.' }, { status: 400 })
  const data = body.data || {}
  if (body.action !== 'bulk' && (typeof data.id !== 'string' || !UUID.test(data.id))) return NextResponse.json({ error: 'Choose a sign.' }, { status: 400 })
  if ((data.label !== undefined && (typeof data.label !== 'string' || !data.label.trim() || data.label.length > 100)) ||
    (data.status !== undefined && !['unprogrammed','programmed','tested','disabled'].includes(data.status)) ||
    ['tested_ios','tested_android'].some(k => data[k] !== undefined && typeof data[k] !== 'boolean')) return NextResponse.json({ error: 'Invalid sign details.' }, { status: 400 })
  return run(body.action, data)
}
