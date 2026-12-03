import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getOwnedRestaurant, rejectUnsafeRequest } from '@/lib/menu-api'
import { readJsonBody } from '@/lib/request-security'
import { enforceRateLimit, ipRateRule } from '@/lib/rate-limit-server'
import { provider, verifySignature } from '@/lib/pos-payments'
import { supabaseAdmin } from '@/lib/supabase'
import { isPaidPlan, subscriptionPlans } from '@/lib/subscription-plans'
import { getPlanCatalog } from '@/lib/plan-catalog'
import { recordPlatformEvent } from '@/lib/platform-events'
import { billingAction, createPlanSubscription, providerPlanId, publicSubscription, reconcileSubscription, subscriptionAccount, SubscriptionError, validateProviderPlan } from '@/lib/subscription-server'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers })
function failed(error: unknown) {
  void recordPlatformEvent('payments','subscription_request_failed','error')
  return error instanceof SubscriptionError ? reply({ error: error.message }, error.status)
    : reply({ error: 'Payment confirmation is temporarily unavailable. Please retry shortly.' }, 503)
}
async function owner(request: Request, action: 'checkout' | 'verify' | 'status' | 'cancel') {
  const limits = { checkout: 5, verify: 30, status: 60, cancel: 5 }
  const ip = await enforceRateLimit([ipRateRule('subscription-' + action, request, action === 'status' ? 180 : 60)], undefined, headers)
  if (ip) return { error: ip }
  const auth = await getOwnedRestaurant()
  if (auth.error) return { error: auth.error }
  const limited = await enforceRateLimit([{ scope: 'subscription-' + action + ':restaurant', subject: auth.restaurantId, limit: limits[action], window: 600 }], undefined, headers)
  if (limited) return { error: limited }
  return { restaurantId: auth.restaurantId }
}
export async function subscriptionCheckout(request: Request) {
  const unsafe = rejectUnsafeRequest(request, false, 2048); if (unsafe) return unsafe
  try {
    const auth = await owner(request, 'checkout'); if (auth.error) return auth.error
    const body = await readJsonBody(request, 2048)
    if (!isPaidPlan(body?.plan)) return reply({ error: 'Choose Standard or Premium. Free does not require a payment.' }, 400)
    const plan = body.plan, account = subscriptionAccount(), catalog=await getPlanCatalog(), planId = catalog[plan].providerPlanId||providerPlanId(plan)
    await validateProviderPlan(account, plan, planId,catalog[plan].monthlyPaise)
    let record = (await billingAction('reserve', { restaurant_id: auth.restaurantId, plan, key_id: account.keyId, plan_id: planId }))!
    if (record.account_key_id !== account.keyId) throw new SubscriptionError('The original subscription account must be reconnected.')
    record = await createPlanSubscription(record, account)
    record = await reconcileSubscription(record)
    if (record.plan_key !== plan || record.status !== 'created') return reply({ error: 'This restaurant already has a subscription. Manage it before choosing another plan.', subscription: publicSubscription(record) }, 409)
    return reply({ keyId: account.keyId, subscriptionId: record.provider_subscription_id, plan,
      name: 'WIIT', description: `${subscriptionPlans[plan].name} monthly subscription`, subscription: publicSubscription(record) })
  } catch (error) { return failed(error) }
}
export async function subscriptionStatus(request: Request) {
  try {
    const auth = await owner(request, 'status'); if (auth.error) return auth.error
    let record = await billingAction('current', { restaurant_id: auth.restaurantId })
    if (record?.provider_subscription_id) record = await reconcileSubscription(record)
    return reply({ subscription: publicSubscription(record) })
  } catch (error) { return failed(error) }
}
export async function subscriptionVerify(request: Request) {
  const unsafe = rejectUnsafeRequest(request, false, 2048); if (unsafe) return unsafe
  try {
    const auth = await owner(request, 'verify'); if (auth.error) return auth.error
    const body = await readJsonBody(request, 2048)
    if (!/^sub_[A-Za-z0-9]+$/.test(body?.subscriptionId || '') || !/^pay_[A-Za-z0-9]+$/.test(body?.paymentId || '')) return reply({ error: 'Invalid payment reference.' }, 400)
    const record = await billingAction('find', { subscription_id: body!.subscriptionId })
    if (!record || record.restaurant_id !== auth.restaurantId) return reply({ error: 'Subscription not found.' }, 404)
    const account = subscriptionAccount()
    if (record.account_key_id !== account.keyId) throw new SubscriptionError('The original payment account must be reconnected.')
    // Subscription checkout signs payment_id|subscription_id (order checkout uses the opposite order).
    if (!verifySignature(`${body!.paymentId}|${record.provider_subscription_id}`, body!.signature, account.keySecret)) return reply({ error: 'Invalid payment signature.' }, 400)
    const updated = await reconcileSubscription(record, body!.paymentId)
    const subscription = publicSubscription(updated)!
    return reply({ confirmed: subscription.active, subscription, message: subscription.active ? 'Your plan is active.' : 'Payment is awaiting confirmation. Check the status again shortly.' }, subscription.active ? 200 : 202)
  } catch (error) { return failed(error) }
}
export async function subscriptionCancel(request: Request) {
  const unsafe = rejectUnsafeRequest(request, false, 2048); if (unsafe) return unsafe
  try {
    const auth = await owner(request, 'cancel'); if (auth.error) return auth.error
    let record = await billingAction('current', { restaurant_id: auth.restaurantId })
    if (!record?.provider_subscription_id) return reply({ error: 'No subscription was found.' }, 404)
    record = await reconcileSubscription(record)
    if (!record.renewal_cancelled && !['cancelled','completed','expired'].includes(record.status)) {
      const account = subscriptionAccount()
      // Stop the mandate immediately; our verified paid-through date preserves the remaining access.
      // A lost cancellation response is recovered by fetching the terminal provider state.
      await provider(account, `subscriptions/${record.provider_subscription_id}/cancel`, { cancel_at_cycle_end: false })
      record = (await billingAction('cancelled_renewal', { id: record.id, restaurant_id: auth.restaurantId }))!
      record = await reconcileSubscription(record)
    }
    return reply({ subscription: publicSubscription(record), message: 'Renewal cancelled. Your paid access continues until the end of the paid period.' })
  } catch (error) { return failed(error) }
}

async function rawBody(request: Request) {
  const reader = request.body?.getReader(); if (!reader) return null
  const chunks: Uint8Array[] = []; let size = 0
  try {
    while (true) {
      const next = await reader.read(); if (next.done) break
      size += next.value.byteLength
      if (size > 65536) { await reader.cancel(); return null }
      chunks.push(next.value)
    }
    return Buffer.concat(chunks).toString('utf8')
  } finally { reader.releaseLock() }
}
export async function subscriptionWebhook(request: Request) {
  try {
    const limited = await enforceRateLimit([ipRateRule('subscription-webhook', request, 600, 60)], undefined, headers)
    if (limited) return limited
    const account = subscriptionAccount(), raw = await rawBody(request)
    if (raw === null) return reply({ error: 'Missing or oversized webhook payload.' }, 413)
    if (!verifySignature(raw, request.headers.get('x-razorpay-signature'), account.webhookSecret)) return reply({ error: 'Invalid webhook signature.' }, 400)
    let event: any
    try { event = JSON.parse(raw) } catch { return reply({ error: 'Invalid webhook payload.' }, 400) }
    if (typeof event.event !== 'string' || !/^(subscription\.(authenticated|activated|charged|pending|halted|paused|resumed|cancelled|completed|expired|updated)|invoice\.paid|payment\.(captured|refunded)|refund\.(created|processed|failed))$/.test(event.event)) return reply({ received: true, ignored: true })
    if(event.event.startsWith('refund.')){
      const id=event.payload?.refund?.entity?.id
      if(!/^rfnd_[A-Za-z0-9]+$/.test(id||''))return reply({error:'Invalid refund reference.'},400)
      const refund=await provider(account,`refunds/${id}`)
      const {error}=await supabaseAdmin().rpc('platform_refund_event',{p_refund:refund,p_key_id:account.keyId})
      if(error&&!['42883','PGRST202'].includes(error.code))throw new Error('Refund event could not be reconciled.')
      return reply({received:true})
    }
    let subscriptionId = event.payload?.subscription?.entity?.id
    if (!subscriptionId) {
      const invoiceId = event.payload?.payment?.entity?.invoice_id || event.payload?.invoice?.entity?.id
      if (!/^inv_[A-Za-z0-9]+$/.test(invoiceId || '')) return reply({ received: true, ignored: true })
      subscriptionId = (await provider(account, `invoices/${invoiceId}`)).subscription_id
    }
    if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId || '')) return reply({ received: true, ignored: true })
    let record = await billingAction('find', { subscription_id: subscriptionId })
    // A webhook can arrive before the create response is attached to the local reservation.
    if (!record) {
      const subscription = await provider(account, `subscriptions/${subscriptionId}`)
      if (!/^[0-9a-f-]{36}$/i.test(subscription.notes?.wiit_checkout_id || '')) return reply({ received: true, ignored: true })
      record = await billingAction('get', { id: subscription.notes.wiit_checkout_id })
      if (!record || record.restaurant_id !== subscription.notes.restaurant_id || record.account_key_id !== account.keyId || record.provider_plan_id !== subscription.plan_id) return reply({ received: true, ignored: true })
      record = (await billingAction('attach', { id: record.id, restaurant_id: record.restaurant_id, subscription_id: subscriptionId }))!
    }
    // Fetch the current provider state: delayed/replayed events cannot roll back newer periods.
    await reconcileSubscription(record)
    return reply({ received: true })
  } catch (error) { return failed(error) }
}
export async function subscriptionJobs(request: Request) {
  const secret = process.env.CRON_SECRET || '', actual = request.headers.get('authorization') || '', expected = `Bearer ${secret}`
  if (secret.length < 32 || Buffer.byteLength(actual) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) return reply({ error: 'Unauthorized.' }, 401)
  try {
    const limited = await enforceRateLimit([{ scope: 'subscription-jobs', subject: 'worker', limit: 2, window: 60 }], undefined, headers)
    if (limited) return limited
    const admin = supabaseAdmin()
    const { data, error } = await admin.from('plan_subscriptions').select('*').not('provider_subscription_id', 'is', null)
      .or('status.not.in.(cancelled,completed,expired,failed),paid_until.gt.' + new Date().toISOString())
      .order('synced_at', { ascending: true }).limit(5)
    if (error) throw new Error('Subscription query failed')
    let reconciled = 0, pending = 0
    // A small parallel batch fits within the scheduled route's execution window.
    for (let i = 0; i < (data || []).length; i += 5) {
      const results = await Promise.allSettled(data!.slice(i, i + 5).map(record => reconcileSubscription(record)))
      results.forEach(result => result.status === 'fulfilled' ? reconciled++ : pending++)
    }
    const expired = await admin.rpc('plan_expire_entitlements')
    if (expired.error) throw new Error('Entitlement expiry failed')
    await recordPlatformEvent('workers','subscription_worker_completed',pending?'warning':'info')
    return reply({ reconciled, pending, expired: expired.data })
  } catch (error) { return failed(error) }
}
