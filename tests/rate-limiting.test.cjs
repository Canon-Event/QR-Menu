const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite')
const { loadServer } = require('./helpers/load-server.cjs')

async function fixture(t) {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  const sql = readFileSync('supabase/phase-rate-limiting.sql', 'utf8')
  await db.exec(sql)
  await db.exec(sql)
  return db
}

test('the counter carries the last bucket forward, discards older buckets and prunes expired keys', async t => {
  const db = await fixture(t)
  const rules = [{ key: 'counter', limit: 1, window: 3600 }]
  const apply = async () => (await db.query('select request_rate_apply($1) as retry', [JSON.stringify(rules)])).rows[0].retry
  assert.equal(await apply(), 0)
  assert.ok(await apply() > 0)
  await db.exec("update request_rate_limits set bucket=floor(extract(epoch from clock_timestamp())/3600)::bigint-1 where key='counter'")
  assert.ok(await apply() > 0)
  await db.exec("update request_rate_limits set bucket=bucket-1 where key='counter'; insert into request_rate_limits(key,expires_at) values ('expired',now()-interval '1 hour')")
  assert.equal(await apply(), 0)
  assert.deepEqual((await db.query('select key, current_count, previous_count from request_rate_limits')).rows, [
    { key: 'counter', current_count: 1, previous_count: 0 },
  ])
  await db.exec('set role anon')
  await assert.rejects(() => apply(), /permission denied/)
  await db.exec('set role service_role')
  await assert.rejects(() => db.query('select key from request_rate_limits'), /permission denied/)
})

test('OTP verification shares an exact recipient budget across app instances and trusted IPs', async t => {
  const db = await fixture(t)
  let providerCalls = 0
  let databaseAvailable = true
  const overrides = {
    '@/lib/supabase': { supabaseAdmin: () => ({ rpc: async (name, args) => {
      assert.equal(name, 'request_rate_apply')
      if (!databaseAvailable) return { data: null, error: { code: 'unavailable' } }
      await db.exec('set role service_role')
      const { rows } = await db.query('select request_rate_apply($1) as retry', [JSON.stringify(args.p_rules)])
      return { data: rows[0].retry }
    } }) },
    '@/lib/supabase-server': { createSupabaseServerClient: async () => ({ auth: { verifyOtp: async () => {
      providerCalls++
      return { error: { message: 'Invalid OTP' } }
    } } }) },
  }
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'fixture-only', TABLE_ACCESS_TRUSTED_IP_HEADER: 'x-proxy-ip' }
  const instance = () => loadServer('app/api/auth/verify-otp/route.ts', overrides, env)
  const first = instance(), second = instance()
  const send = (api, ip, email = 'Guest@Example.test') => api.POST(new Request('https://menu.test/api/auth/verify-otp', {
    method: 'POST', headers: { 'x-proxy-ip': ip }, body: JSON.stringify({ email, token: '000000' }),
  }))

  for (let i = 0; i < 10; i++) assert.equal((await send(first, '192.0.2.1')).status, 400)
  const denied = await send(second, '192.0.2.2', ' guest@example.test ')
  assert.equal(denied.status, 429)
  assert.ok(Number(denied.headers.get('retry-after')) >= 60)
  assert.equal(providerCalls, 10)
  assert.equal((await send(second, '192.0.2.2', 'other@example.test')).status, 400)

  await db.exec('reset role')
  const filter = "where key like 'email-otp-verify:recipient:%' and cardinality(attempts)=10"
  const blockedUntil = async () => (await db.query(`select blocked_until::text from request_rate_limits ${filter}`)).rows[0].blocked_until
  const expiry = await blockedUntil()
  assert.equal((await send(first, '192.0.2.1')).status, 429)
  await db.exec('reset role')
  assert.equal(await blockedUntil(), expiry)
  await db.exec(`update request_rate_limits set blocked_until=now()-interval '1 second',
    attempts=array_fill(now()-interval '11 minutes',array[10]) ${filter}`)
  assert.equal((await send(second, '192.0.2.2')).status, 400)
  databaseAvailable = false
  assert.equal((await send(first, '192.0.2.1')).status, 503)
  assert.equal(providerCalls, 12)
})
