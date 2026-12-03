import { NextResponse } from 'next/server'
import { rejectUnsafeRequest } from '@/lib/menu-api'
import { readJsonBody } from '@/lib/request-security'
import { enforceRateLimit, ipRateRule } from '@/lib/rate-limit-server'
import { normalizeLoyaltyPhone } from '@/lib/loyalty'
import { createLoyaltyClient } from '@/lib/loyalty-server'

export async function POST(request: Request) {
  const unsafe = rejectUnsafeRequest(request); if (unsafe) return unsafe
  const body = await readJsonBody(request)
  if (!body || !['send', 'verify', 'signout'].includes(body.action)) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  try {
    const client = await createLoyaltyClient()
    if (body.action === 'signout') {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) return NextResponse.json({ error: 'Could not sign out. Try again.' }, { status: 503 })
      return NextResponse.json({ ok: true })
    }
    if (process.env.LOYALTY_PHONE_AUTH_ENABLED !== 'true') return NextResponse.json({ error: 'Phone sign-in is not ready at this restaurant yet.' }, { status: 503 })
    const phone = normalizeLoyaltyPhone(body.phone)
    if (!phone || !/^[a-z0-9-]{3,50}$/.test(body.slug || '')) return NextResponse.json({ error: 'Enter a valid phone number with country code.' }, { status: 400 })
    const sending = body.action === 'send'
    const scope = sending ? 'sms-otp-send' : 'sms-otp-verify'
    if (!sending && (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code))) return NextResponse.json({ error: 'Enter the six-digit code from your SMS.' }, { status: 400 })
    const throttled = await enforceRateLimit([
      ipRateRule(scope, request, sending ? 30 : 60),
      { scope: `${scope}:recipient`, subject: phone, limit: sending ? 3 : 10, window: 600, cooldown: 60 },
    ], 'Too many attempts. Please try again later.')
    if (throttled) return throttled
    const { data: restaurant } = await client.from('restaurants').select('id').eq('slug', body.slug).eq('is_active', true).maybeSingle()
    const { data: program } = restaurant ? await client.from('loyalty_programs').select('enabled').eq('restaurant_id', restaurant.id).maybeSingle() : { data: null }
    // Existing members can still sign in and redeem earned rewards when enrollment is paused.
    if (!program) return NextResponse.json({ error: 'Rewards are unavailable at this restaurant.' }, { status: 404 })
    if (sending) {
      const { error } = await client.auth.signInWithOtp({ phone, options: { shouldCreateUser: true, channel: 'sms' } })
      if (error) return NextResponse.json({ error: 'We could not send a code. Please wait a minute and try again.' }, { status: 400 })
      return NextResponse.json({ ok: true })
    }
    const { error } = await client.auth.verifyOtp({ phone, token: body.code, type: 'sms' })
    if (error) return NextResponse.json({ error: 'That code is incorrect or expired. Please try again.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch { return NextResponse.json({ error: 'Phone sign-in is temporarily unavailable.' }, { status: 503 }) }
}
