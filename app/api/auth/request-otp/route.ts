import { NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/request-security'
import { enforceRateLimit, ipRateRule } from '@/lib/rate-limit-server'
import { createSupabaseServerClient } from '@/lib/supabase-server'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(request: Request) {
  const body = await readJsonBody(request)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!email || email.length > 254 || !emailPattern.test(email)) return NextResponse.json({ error: 'Unable to process your request.' }, { status: 400 })
  const throttled = await enforceRateLimit([
    ipRateRule('email-otp-send', request, 30),
    { scope: 'email-otp-send:recipient', subject: email, limit: 5, window: 600, cooldown: 60 },
  ], 'Please wait before trying again.')
  if (throttled) return throttled

  try {
    const supabase = await createSupabaseServerClient()
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: new URL('/dashboard', request.url).toString() } })
    if (error) return NextResponse.json({ error: 'Unable to process your request.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Unable to process your request.' }, { status: 500 })
  }
}
