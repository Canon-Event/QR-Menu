import { staffAuth } from '@/lib/staff-server'
import { rejectUnsafeRequest } from '@/lib/menu-api'
import { readJsonBody } from '@/lib/request-security'
import { tableResponse } from '@/lib/table-access-server'
import { UUID } from '@/lib/pos'

async function floor(request: Request, action: string, id?: string, version?: number) {
  const auth = await staffAuth(request, 'billing')
  if ('error' in auth) return auth.error
  const { data, error } = await auth.supabase.rpc('staff_floor', {
    p_restaurant: auth.restaurantId, p_action: action, p_id: id ?? null, p_version: version ?? null,
  })
  return tableResponse(data, error)
}
export function GET(request: Request) { return floor(request, 'list') }
export async function POST(request: Request) {
  const unsafe = rejectUnsafeRequest(request, false, 1024)
  if (unsafe) return unsafe
  const body = await readJsonBody(request, 1024)
  if (!body || !['serve','clean','acknowledge','resolve'].includes(body.action) || typeof body.id !== 'string' || !UUID.test(body.id) ||
      (body.action === 'serve' && !Number.isSafeInteger(body.version))) {
    return tableResponse({ error: 'Invalid floor action.', http_status: 400 })
  }
  return floor(request, body.action, body.id, body.version)
}
