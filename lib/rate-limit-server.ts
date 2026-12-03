import 'server-only'
import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { trustedClientIp } from '@/lib/table-access-server'

type RateRule = {
  scope: string
  subject: string
  limit: number
  window: number
  cooldown?: number
}

export function ipRateRule(scope: string, request: Request, limit: number, window = 600): RateRule {
  return { scope: `${scope}:ip`, subject: trustedClientIp(request), limit, window }
}

export async function enforceRateLimit(
  rules: RateRule[],
  message = 'Too many requests. Please try again later.',
  headers?: HeadersInit,
) {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('Cache-Control', 'private, no-store')
  try {
    const secret = process.env.RATE_LIMIT_HASH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!secret) throw new Error('Missing rate limit secret')
    const { data: retry, error } = await supabaseAdmin().rpc('request_rate_apply', {
      p_rules: rules.map(({ scope, subject, ...rule }) => ({
        ...rule,
        key: `${scope}:${createHmac('sha256', secret).update(JSON.stringify([scope, subject])).digest('hex')}`,
      })),
    })
    if (error || typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) {
      throw new Error('Invalid rate limit result')
    }
    if (retry === 0) return null
    responseHeaders.set('Retry-After', String(retry))
    return NextResponse.json({ error: message }, { status: 429, headers: responseHeaders })
  } catch {
    return NextResponse.json({ error: 'This service is temporarily unavailable. Please try again later.' }, { status: 503, headers: responseHeaders })
  }
}
