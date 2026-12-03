import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'
import { provider, ProviderError, type Merchant } from '@/lib/pos-payments'
import { subscriptionPlans, type PaidPlan } from '@/lib/subscription-plans'

export type PlanSubscription = {
  id: string; restaurant_id: string; plan_key: PaidPlan; tier: number; account_key_id: string;
  provider_plan_id: string; provider_subscription_id: string | null; status: string;
  paid_until: string | null; paid_count: number; last_payment_id: string | null;
  renewal_cancelled: boolean; created_at: string; synced_at: string; fresh?: boolean;
  monthly_paise?: number; setup_paise?: number; pricing_version?: string;
  pending_plan_key?: PaidPlan|null; pending_plan_id?:string|null; pending_monthly_paise?:number|null;
}
export class SubscriptionError extends Error {
  constructor(message: string, public status = 503) { super(message) }
}
export function subscriptionAccount(): Merchant {
  const keyId = process.env.RAZORPAY_KEY_ID || '', keySecret = process.env.RAZORPAY_KEY_SECRET || ''
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || ''
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) || keySecret.length < 16 || webhookSecret.length < 16) {
    throw new SubscriptionError('Plan payments are not configured yet. Please contact the WIIT team.')
  }
  return { keyId, keySecret, webhookSecret }
}
export function providerPlanId(plan: PaidPlan) {
  const value = (plan === 'premium' ? process.env.RAZORPAY_PREMIUM_PLAN_ID : process.env.RAZORPAY_STANDARD_PLAN_ID) || ''
  if (!/^plan_[A-Za-z0-9]+$/.test(value)) throw new SubscriptionError('This plan is not available for checkout yet. Please contact the WIIT team.')
  return value
}
export async function billingAction(action: string, data: Record<string, unknown> = {}): Promise<PlanSubscription | null> {
  const result = await supabaseAdmin().rpc('plan_billing_action', { p_action: action, p_data: data })
  if (result.error) throw new SubscriptionError(result.error.code === '23505'
    ? 'There is already a subscription for this restaurant. Check its status before starting another.'
    : 'Subscription billing is temporarily unavailable. Please try again shortly.', result.error.code === '23505' ? 409 : 503)
  return result.data
}
export function publicSubscription(record: PlanSubscription | null) {
  if (!record) return null
  return { id: record.id, plan: record.plan_key, status: record.status, paidUntil: record.paid_until,
    active: Boolean(record.paid_until && Date.parse(record.paid_until) > Date.now()), renewalCancelled: record.renewal_cancelled || ['cancelled','completed','expired'].includes(record.status) }
}
export async function validateProviderPlan(account: Merchant, plan: PaidPlan, id: string, expectedPaise = subscriptionPlans[plan].monthlyPaise as number) {
  const result = await provider(account, `plans/${id}`)
  if (result.id !== id || result.period !== 'monthly' || result.interval !== 1 || result.item?.currency !== 'INR'
    || result.item?.amount !== expectedPaise) {
    throw new SubscriptionError('The payment plan does not match the displayed price. Please contact the WIIT team.')
  }
}
function checkedSubscription(record: PlanSubscription, account: Merchant, subscription: any) {
  if (record.account_key_id !== account.keyId || subscription?.id !== record.provider_subscription_id
    || ![record.provider_plan_id,record.pending_plan_id].includes(subscription?.plan_id) || subscription?.quantity !== 1
    || subscription?.notes?.wiit_checkout_id !== record.id || subscription?.notes?.restaurant_id !== record.restaurant_id
    || subscription?.offer_id) throw new SubscriptionError('The subscription could not be verified.')
}

// An uncertain create is reconciled by its server-generated note, never blindly posted again.
export async function recoverSubscription(record: PlanSubscription, account: Merchant) {
  if (record.provider_subscription_id) return record
  for (let skip = 0; skip < 500; skip += 100) {
    const result = await provider(account, `subscriptions?count=100&skip=${skip}`)
    if (!Array.isArray(result.items)) throw new SubscriptionError('Subscription confirmation is delayed. Please try again shortly.')
    const matches = result.items.filter((s: any) => s.notes?.wiit_checkout_id === record.id && s.notes?.restaurant_id === record.restaurant_id)
    if (matches.length > 1) throw new SubscriptionError('Subscription confirmation needs assistance. Please contact the WIIT team.')
    if (matches.length === 1) {
      const match = matches[0]
      if (!/^sub_[A-Za-z0-9]+$/.test(match.id)) throw new SubscriptionError('Invalid subscription reference.')
      checkedSubscription({ ...record, provider_subscription_id: match.id }, account, match)
      return (await billingAction('attach', { id: record.id, restaurant_id: record.restaurant_id, subscription_id: match.id }))!
    }
    if (result.items.length < 100) break
  }
  throw new SubscriptionError('Your checkout is awaiting confirmation. Please retry shortly; another subscription will not be created.', 409)
}

export async function createPlanSubscription(record: PlanSubscription, account: Merchant) {
  if (!record.fresh) return recoverSubscription(record, account)
  const plan = { ...subscriptionPlans[record.plan_key], monthlyPaise:record.monthly_paise??subscriptionPlans[record.plan_key].monthlyPaise, setupPaise:record.setup_paise??subscriptionPlans[record.plan_key].setupPaise }
  try {
    const subscription = await provider(account, 'subscriptions', {
      plan_id: record.provider_plan_id, total_count: 120, quantity: 1, customer_notify: true,
      expire_by: Math.floor(Date.now() / 1000) + 86400,
      // Immediate start: first charge is monthly price plus the one-time Premium setup.
      ...(plan.setupPaise ? { addons: [{ item: { name: 'WIIT Premium setup (one-time)', amount: plan.setupPaise, currency: 'INR' } }] } : {}),
      notes: { wiit_checkout_id: record.id, restaurant_id: record.restaurant_id, wiit_plan: record.plan_key },
    })
    if (!/^sub_[A-Za-z0-9]+$/.test(subscription.id || '')) throw new SubscriptionError('Subscription confirmation is delayed.')
    checkedSubscription({ ...record, provider_subscription_id: subscription.id }, account, subscription)
    return (await billingAction('attach', { id: record.id, restaurant_id: record.restaurant_id, subscription_id: subscription.id }))!
  } catch (error) {
    if (error instanceof ProviderError && error.rejected) await billingAction('failed', { id: record.id, restaurant_id: record.restaurant_id })
    throw error
  }
}

export async function reconcileSubscription(record: PlanSubscription, paymentId?: string) {
  const account = subscriptionAccount()
  if (!record.provider_subscription_id) return record
  const subscription = await provider(account, `subscriptions/${record.provider_subscription_id}`)
  checkedSubscription(record, account, subscription)
  if (!['created','authenticated','active','pending','halted','paused','cancelled','completed','expired'].includes(subscription.status)) throw new SubscriptionError('Invalid subscription status.')
  const update: Record<string, unknown> = { id: record.id, restaurant_id: record.restaurant_id, status: subscription.status }
  let payment: any = null, invoice: any = null
  if (paymentId) {
    payment = await provider(account, `payments/${paymentId}`)
    if (!/^inv_[A-Za-z0-9]+$/.test(payment.invoice_id || '')) throw new SubscriptionError('Payment is awaiting its subscription invoice.', 202)
    invoice = await provider(account, `invoices/${payment.invoice_id}`)
    if (invoice.subscription_id !== record.provider_subscription_id || invoice.payment_id !== paymentId) throw new SubscriptionError('Payment does not belong to this subscription.', 400)
  } else if (subscription.paid_count > 0) {
    const invoices = await provider(account, `invoices?subscription_id=${record.provider_subscription_id}&count=10`)
    if (!Array.isArray(invoices.items)) throw new SubscriptionError('Subscription invoices are unavailable.')
    invoice = invoices.items.filter((i: any) => i.subscription_id === record.provider_subscription_id && i.status === 'paid')
      .sort((a: any, b: any) => (b.issued_at || b.created_at || 0) - (a.issued_at || a.created_at || 0))[0]
    if (invoice && /^pay_[A-Za-z0-9]+$/.test(invoice.payment_id || '')) payment = await provider(account, `payments/${invoice.payment_id}`)
  }
  if (payment && invoice) {
    const switching=Boolean(record.pending_plan_id&&subscription.plan_id===record.pending_plan_id)
    const plan = {monthlyPaise:switching?record.pending_monthly_paise!:(record.monthly_paise??subscriptionPlans[record.plan_key].monthlyPaise),setupPaise:switching?0:(record.setup_paise??subscriptionPlans[record.plan_key].setupPaise)}, start = subscription.current_start, end = subscription.current_end
    const expected = plan.monthlyPaise + (subscription.paid_count === 1 ? plan.setupPaise : 0)
    if (payment.id === record.last_payment_id && payment.amount_refunded >= payment.amount && payment.amount > 0) update.revoked_payment_id = payment.id
    // Authentication alone, an old invoice, partial payments and unconfirmed captures cannot unlock a plan.
    if (['active','cancelled','completed'].includes(subscription.status) && Number.isSafeInteger(subscription.paid_count) && subscription.paid_count > 0
      && Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= Date.now() / 1000 + 60
      && end > start && end - start <= 32 * 86400 && payment.created_at >= start - 300 && payment.created_at < end
      && payment.status === 'captured' && [true,1,'1'].includes(payment.captured) && !payment.amount_refunded
      && payment.amount === expected && payment.currency === 'INR' && invoice.currency === 'INR'
      && invoice.status === 'paid' && invoice.amount_paid === expected && invoice.subscription_id === record.provider_subscription_id
      && invoice.payment_id === payment.id && payment.invoice_id === invoice.id && payment.order_id === invoice.order_id
      && (payment.id !== record.last_payment_id || end <= Date.parse(record.paid_until || '') / 1000)) {
      update.paid_until = end; update.paid_count = subscription.paid_count; update.payment_id = payment.id
      update.amount_paise=payment.amount;update.captured_at=payment.created_at
      if(switching){update.switch_plan=true;update.verified_plan_id=subscription.plan_id}
    }
  }
  return (await billingAction('apply', update))!
}
