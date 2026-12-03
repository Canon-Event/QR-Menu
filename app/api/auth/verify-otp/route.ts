import { NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/request-security'
import { enforceRateLimit, ipRateRule } from '@/lib/rate-limit-server'
import { createSupabaseServerClient } from '@/lib/supabase-server'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(request: Request) {
  const body = await readJsonBody(request)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (!email || email.length > 254 || !emailPattern.test(email) || !/^\d{6,8}$/.test(token)) return NextResponse.json({ error: 'Unable to verify this code.' }, { status: 400 })
  const throttled = await enforceRateLimit([
    ipRateRule('email-otp-verify', request, 60),
    { scope: 'email-otp-verify:recipient', subject: email, limit: 10, window: 600, cooldown: 60 },
  ], 'Unable to verify this code right now.')
  if (throttled) return throttled

  try {
    const supabase = await createSupabaseServerClient()
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
    if (error) return NextResponse.json({ error: 'Unable to verify this code.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Unable to verify this code.' }, { status: 500 })
  }
}
