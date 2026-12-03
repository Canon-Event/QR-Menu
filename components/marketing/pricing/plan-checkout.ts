import { isPaidPlan, subscriptionPlans } from '@/lib/subscription-plans'

type CurrentPlan = { id: string; plan: 'standard'|'premium'; status: string; active: boolean; paidUntil: string|null; renewalCancelled: boolean }
type CheckoutResponse = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string }
type Checkout = { open(): void; close(): void; on(event: string, listener: () => void): void }
type RazorpayWindow = Window & { Razorpay?: new (options: Record<string, unknown>) => Checkout }
let checkoutScript: Promise<void> | null = null
function loadCheckout() {
  if ((window as RazorpayWindow).Razorpay) return Promise.resolve()
  if (checkoutScript) return checkoutScript
  checkoutScript = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'; script.async = true
    const timeout = window.setTimeout(() => done(false), 15000)
    function done(ok: boolean) {
      window.clearTimeout(timeout); script.onload = script.onerror = null
      if (ok && (window as RazorpayWindow).Razorpay) resolve()
      else { script.remove(); checkoutScript = null; reject(new Error('Secure checkout could not load. Please try again.')) }
    }
    script.onload = () => done(true); script.onerror = () => done(false)
    document.head.append(script)
  })
  return checkoutScript
}

// The approved HTML owns the dialog. Attach checkout controls inside the same scoped lifecycle.
export function initializePlanCheckout(content: HTMLElement) {
  const dialog = content.querySelector<HTMLDialogElement>('#plan-dialog')!
  const demo = content.querySelector<HTMLElement>('#dialog-demo-link')!
  const controls = document.createElement('div'); controls.className = 'plan-checkout'
  const terms = document.createElement('p'); terms.className = 'checkout-terms'
  const primary = document.createElement('button'); primary.type = 'button'; primary.className = 'button checkout-primary'; primary.id = 'plan-checkout-start'
  const status = document.createElement('p'); status.className = 'checkout-status'; status.id = 'plan-checkout-status'
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true')
  primary.setAttribute('aria-describedby', status.id)
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'checkout-cancel'; cancel.hidden = true
  controls.append(terms, primary, status, cancel); demo.before(controls)
  let selected = 'free', active = true, busy = false, checking = false, cancelConfirm = false
  let current: CurrentPlan | null = null, checkout: Checkout | null = null, selection = 0
  const root=content.closest<HTMLElement>('#wiit-pricing-page')!
  function price(plan:'standard'|'premium'){
    return {monthly:Number(root.dataset[plan+'Monthly'])||subscriptionPlans[plan].monthlyPaise,setup:root.dataset[plan+'Setup']===undefined?subscriptionPlans[plan].setupPaise:Number(root.dataset[plan+'Setup'])}
  }
  const money=(paise:number)=>'₹'+new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(paise/100)
  const requests = new Set<AbortController>()
  function message(text: string, error = false) { status.textContent = text; status.dataset.state = error ? 'error' : 'info' }
  function reopen() { if (active && !dialog.open) dialog.showModal() }
  async function request(path: string, body?: Record<string, unknown>) {
    const controller = new AbortController(); requests.add(controller)
    const timeout = window.setTimeout(() => controller.abort(), 20000)
    try {
      const response = await fetch('/api/subscriptions' + path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : {}, ...(body ? { body: JSON.stringify(body) } : {}), signal: controller.signal })
      const data = await response.json().catch(() => ({}))
      if (!active) throw new Error('Checkout closed.')
      return { response, data }
    } finally { window.clearTimeout(timeout); requests.delete(controller) }
  }
  function authentication(code: number) {
    const next = '/plans?plan=' + selected
    if (code === 401) { window.location.assign('/login?next=' + encodeURIComponent(next)); return true }
    if (code === 404) { window.location.assign('/dashboard/setup?next=' + encodeURIComponent(next)); return true }
    return false
  }
  function render() {
    controls.hidden = selected === 'tip'; primary.disabled = busy
    content.querySelectorAll<HTMLButtonElement>('[data-choose]').forEach(button => { button.disabled = busy })
    primary.setAttribute('aria-busy', String(busy))
    const paid = isPaidPlan(selected)
    const amounts=isPaidPlan(selected)?price(selected):null
    terms.textContent = amounts ? (amounts.setup ? money(amounts.monthly+amounts.setup)+' today, including setup. Then '+money(amounts.monthly)+'/month.' : money(amounts.monthly)+'/month, starting today.') + ' Renews monthly until cancelled. No trial is applied to this checkout.'
      : 'Start Free with no monthly subscription. The advertised 2% per-order fee applies separately.'
    cancel.hidden = !current || current.renewalCancelled || ['cancelled','completed','expired','failed'].includes(current.status)
    cancel.disabled = busy
    cancel.textContent = cancelConfirm ? 'Confirm cancellation of renewal' : 'Cancel renewal'
    if (busy) primary.textContent = 'Please wait…'
    else if (checking) primary.textContent = 'Check payment status'
    else if (current?.active || (current && ['authenticated','active','pending','halted','paused'].includes(current.status))) primary.textContent = 'Go to dashboard'
    else primary.textContent = isPaidPlan(selected) ? 'Continue with ' + subscriptionPlans[selected].name : 'Get started free'
  }
  function showCurrent() {
    if (!current) return
    const until = current.paidUntil ? new Date(current.paidUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
    if (current.active) message(`Your ${subscriptionPlans[current.plan].name} plan is active${until ? ' until ' + until : ''}.${current.renewalCancelled ? ' Renewal is cancelled.' : ''}`)
    else if (current.status === 'creating') message('Your checkout is awaiting confirmation. Retry shortly to recover the same subscription.')
    else if (!['created','failed','expired'].includes(current.status)) message('Your subscription is ' + current.status + '. Check its status before starting another plan.')
  }
  async function select(plan: string) {
    selected = plan; current = null; checking = false; cancelConfirm = false; message(''); render()
    if(isPaidPlan(plan)){
      const amounts=price(plan)
      content.querySelector('#dialog-price')!.textContent=amounts.setup?money(amounts.monthly+amounts.setup)+' for the first month':money(amounts.monthly)+' / month'
    }
    if(plan==='free'||isPaidPlan(plan))content.querySelector('#dialog-description')!.textContent=content.dataset[plan+'Services']||'Review the current included services in the comparison above before choosing a plan.'
    const version = ++selection
    if (plan === 'tip' || busy) return
    try {
      const { response, data } = await request('')
      if (!active || version !== selection) return
      if (response.ok) { current = data.subscription; showCurrent(); render() }
      // Public visitors can review the plan; authentication is requested when they continue.
    } catch { /* Keep the purchase action available; it will report an actionable request error. */ }
  }
  async function continuePlan() {
    if (busy) return
    selection++
    busy = true; message(''); render()
    try {
      if (checking) {
        const { response, data } = await request('')
        if (authentication(response.status)) return
        if (!response.ok) throw new Error(data.error || 'Could not check the payment. Please retry.')
        current = data.subscription; checking = !current?.active
        message(current?.active ? 'Your plan is active. You can open your dashboard.' : 'Payment is awaiting confirmation. Please check again shortly.')
        return
      }
      if (current?.active || (current && ['authenticated','active','pending','halted','paused'].includes(current.status))) { window.location.assign('/dashboard'); return }
      if (!isPaidPlan(selected)) {
        const { response, data } = await request('')
        if (authentication(response.status)) return
        if (!response.ok) throw new Error(data.error || 'Could not open your account.')
        window.location.assign('/dashboard'); return
      }
      const { response, data } = await request('/checkout', { plan: selected })
      if (authentication(response.status)) return
      if (!response.ok) {
        if (data.subscription) { current = data.subscription; showCurrent() }
        const retry = response.headers.get('retry-after')
        throw new Error((data.error || 'Could not start checkout.') + (response.status === 429 && retry ? ` Try again in ${retry} seconds.` : ''))
      }
      await loadCheckout()
      if (!active) return
      const Constructor = (window as RazorpayWindow).Razorpay!
      let verifying = false
      checkout = new Constructor({ key: data.keyId, subscription_id: data.subscriptionId, name: data.name, description: data.description,
        theme: { color: '#172b45' },
        handler: async (payment: CheckoutResponse) => {
          if (!active || verifying) return
          verifying = true; checking = true
          try {
            if (payment.razorpay_subscription_id !== data.subscriptionId) throw new Error('Checkout returned a different subscription. Please check your payment status.')
            const result = await request('/verify', { subscriptionId: data.subscriptionId, paymentId: payment.razorpay_payment_id, signature: payment.razorpay_signature })
            if (!result.response.ok) throw new Error(result.data.error || 'Verification is delayed. Please check payment status.')
            current = result.data.subscription; checking = !result.data.confirmed
            message(result.data.message || 'Payment is awaiting confirmation.')
          } catch (error) { if (active) message(error instanceof Error ? error.message : 'Verification is delayed. Check payment status.', true) }
          finally { if (active) { busy = false; reopen(); render() } }
        },
        modal: { ondismiss: () => { if (active && !verifying) { busy = false; message('Checkout closed. You can continue when you are ready.'); reopen(); render() } } },
      })
      checkout.on('payment.failed', () => { if (active) { message('The payment did not complete. You can retry this checkout.', true); busy = false; reopen(); render() } })
      // A native modal dialog would otherwise make Razorpay's iframe inert.
      dialog.close(); checkout.open(); return
    } catch (error) { if (active) { message(error instanceof Error && error.name !== 'AbortError' ? error.message : 'This is taking longer than expected. Please retry; the same checkout will be reused.', true); reopen() } }
    finally { if (active && dialog.open) { busy = false; render() } }
  }
  async function cancelRenewal() {
    if (busy) return
    if (!cancelConfirm) { cancelConfirm = true; render(); return }
    busy = true; render()
    try {
      const { response, data } = await request('/cancel', {})
      if (!response.ok) throw new Error(data.error || 'Cancellation is awaiting confirmation. Check the subscription again.')
      current = data.subscription; message(data.message); cancelConfirm = false
    } catch (error) { if (active) message(error instanceof Error ? error.message : 'Could not cancel renewal.', true) }
    finally { if (active) { busy = false; render() } }
  }
  primary.addEventListener('click', continuePlan); cancel.addEventListener('click', cancelRenewal)
  return { select, dispose() {
    active = false; requests.forEach(controller => controller.abort()); checkout?.close()
    primary.removeEventListener('click', continuePlan); cancel.removeEventListener('click', cancelRenewal); controls.remove()
  } }
}
