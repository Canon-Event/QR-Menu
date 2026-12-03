import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { UUID } from '@/lib/pos'
import { enforceRateLimit, ipRateRule } from '@/lib/rate-limit-server'
import { notificationHeaders } from '@/lib/notification-server'
export const dynamic = 'force-dynamic'
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!UUID.test(token)) return NextResponse.json({ error: 'Order tracking link unavailable.' }, { status: 404, headers: notificationHeaders })
  const throttled = await enforceRateLimit([
    ipRateRule('order-tracking', request, 6000, 60),
    { scope: 'order-tracking:token', subject: token.toLowerCase(), limit: 30, window: 60 },
  ], 'Please wait before checking again.', notificationHeaders)
  if (throttled) return throttled
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: 'Tracking is temporarily unavailable.' }, { status: 503, headers: notificationHeaders })
  const { data, error } = await supabaseAdmin().rpc('order_tracking', { p_token: token })
  if (error) return NextResponse.json({ error: 'Tracking is temporarily unavailable.' }, { status: 503, headers: notificationHeaders })
  return NextResponse.json(data ? { order: data } : { error: 'This tracking link is no longer available.' }, { status: data ? 200 : 404, headers: notificationHeaders })
}
