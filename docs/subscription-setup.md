# Razorpay payments for WIIT plans

Platform operators can manage pricing versions, next-renewal changes and membership refunds through the [super-admin workspace](platform-admin.md), after its separate migration and access allowlist are installed.

The `/plans` page uses Razorpay **Subscriptions** for monthly WIIT membership. These credentials belong to WIIT and are separate from `POS_RAZORPAY_ACCOUNTS`, which receives restaurant food-bill payments.

| Plan | Initial charge | Subsequent monthly charge |
| --- | ---: | ---: |
| Free | No subscription checkout | No monthly subscription |
| Standard | ₹1,499 | ₹1,499 |
| Premium | ₹4,599, including ₹1,600 setup | ₹2,999 |

Checkout starts immediately. No trial is created. The Premium setup charge is a one-time subscription add-on, not a second recurring plan. The initial mandate permits up to 120 monthly billing cycles and can be cancelled earlier. This integration does not collect the Free plan's advertised 2% commission on food orders; that requires a separate platform-fee/settlement arrangement.

## Activate in test mode

1. Apply `supabase/phase-rate-limiting.sql`, then `supabase/phase-subscriptions.sql` using the Supabase SQL Editor. The base `supabase/schema.sql` must already be installed; do not rerun it on an existing database. The incremental migrations are repeatable. The subscription migration adds durable billing records and prevents restaurant owners from editing their own paid tier directly.
2. Enable Subscriptions in your WIIT Razorpay account's **test mode**. Create two plans with **monthly** frequency, interval **1**, and currency **INR**: Standard for **149900 paise**, and Premium for **299900 paise**. Do not add setup to the recurring Premium plan; the server adds **160000 paise** once during subscription creation. Do not attach a trial or offer. The server checks the provider plan against these amounts before creating a checkout.
3. Set these server-side variables in `.env.local` and the deployment's secret manager. Never use `NEXT_PUBLIC_` for the secret keys or commit them:

   ```dotenv
   RAZORPAY_KEY_ID=rzp_test_REPLACE
   RAZORPAY_KEY_SECRET=REPLACE_WITH_KEY_SECRET
   RAZORPAY_WEBHOOK_SECRET=REPLACE_WITH_A_RANDOM_SECRET_OF_32_OR_MORE_CHARACTERS
   RAZORPAY_STANDARD_PLAN_ID=plan_REPLACE_STANDARD
   RAZORPAY_PREMIUM_PLAN_ID=plan_REPLACE_PREMIUM
   ```

   Also configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Rate limits use `RATE_LIMIT_HASH_SECRET`, falling back to the service-role key. On Vercel the existing limiter uses the trusted Vercel IP header. With another proxy, set `TABLE_ACCESS_TRUSTED_IP_HEADER` to an IP header the proxy **strips and rewrites**. Without a trusted IP, requests share the `unknown` IP budget; restaurant limits still apply.
4. Create a webhook at `https://YOUR_DOMAIN/api/subscriptions/webhook` using the same `RAZORPAY_WEBHOOK_SECRET`. Subscribe to `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.paused`, `subscription.resumed`, `subscription.cancelled`, `subscription.completed`, `subscription.updated`, `invoice.paid`, `payment.captured`, and `payment.refunded`. For admin-issued refunds also enable `refund.created`, `refund.processed`, and `refund.failed`. Use a temporary HTTPS tunnel for local webhook testing.
5. Configure a scheduler to call `POST /api/subscriptions/jobs` every minute with `Authorization: Bearer CRON_SECRET`. Use the existing `CRON_SECRET` variable, with at least 32 characters. This reconciles up to 5 subscriptions per run and removes expired paid access. Schedule this job separately from `/api/notifications/jobs`; neither endpoint calls the other. Increase worker throughput before exceeding the documented batch capacity.
6. Restart the app, sign in as a restaurant owner, open `/plans`, choose a paid plan, and select **Continue with Standard/Premium**. New users return to the selected plan after OTP sign-in and restaurant setup. The purchase still requires a deliberate click.
7. Complete a Razorpay test payment. Confirm the first Premium amount is ₹4,599 and the recurring plan is ₹2,999. Verify the webhook returns 200, the restaurant tier changes only after capture, a repeated callback does not duplicate billing records, cancellation stops renewal while preserving paid access, and the scheduled job expires unpaid access. Also test a dismissed checkout, failed payment, delayed verification, renewal, and a repeated webhook.

Test and live mode require separate keys, plans, and webhook configuration. To go live, repeat these steps in live mode after the Razorpay account is approved. There are no real credentials or real charges in the automated tests, and live activation has not been verified.

## Change Premium to ₹4,599 initially, then ₹2,999/month

Create a monthly INR Razorpay plan at **₹2,999 (299900 paise)**. For an existing installation, open **Super admin → Plans & pricing → Premium → Publish pricing version** and set monthly **₹2,999**, setup **₹1,600**, and the new `plan_...` ID. Enter rupees in the admin form; the API converts them to paise. Set `RAZORPAY_PREMIUM_PLAN_ID` to this ID for installations using the environment fallback. The first charge is **₹2,999 + ₹1,600 = ₹4,599**; subsequent renewals charge only **₹2,999**.

Rerunning migrations does not replace a published pricing version or reprice existing subscribers. Existing memberships keep their recorded terms unless a separate next-renewal change is scheduled. No additional SQL migration is needed to publish this price.

## How a purchase works

1. The existing pricing dialog shows the amount and monthly renewal terms. Free opens account setup/dashboard without creating a Razorpay subscription.
2. `POST /api/subscriptions/checkout` checks the owner session, request origin, shared rate limits, and provider plan. The browser supplies only `standard` or `premium`; it cannot set prices, merchant credentials, or the restaurant receiving the membership.
3. A PostgreSQL transaction reserves one checkout for the restaurant. The server creates a Razorpay subscription and saves its ID. Repeated clicks and concurrent requests reuse that reservation. A timed-out create is looked up by its unique server note, never blindly created again. If it cannot be found among the latest 500 provider subscriptions, support must reconcile it before a replacement is allowed.
4. The browser loads Razorpay's hosted Checkout and supplies the public key ID and subscription ID. The native pricing dialog closes first so it cannot block the payment iframe.
5. `POST /api/subscriptions/verify` validates the HMAC signature of `payment_id|subscription_id`, checks ownership, and fetches the subscription, invoice, and captured payment from Razorpay. Amount, currency, subscription association, and current billing period must match. A mandate authentication or browser success message alone cannot unlock paid features.
6. Verified payment updates `plan_subscriptions`, the existing `subscriptions` record, and `restaurants.tier` in a transaction. A signed webhook provides the recovery path if the customer closes the browser. Webhooks fetch the current provider state rather than trusting an old event snapshot. A previously verified payment cannot extend a later billing period.
7. Owners can reopen a plan dialog to see their current membership, check pending verification, and cancel renewal. Cancellation requires a second click, immediately cancels the provider mandate, and preserves the verified paid-through date in WIIT. A lost cancellation response can be recovered by checking the provider's cancelled state. A second paid subscription is blocked until the existing paid access has ended. Approved operators can schedule next-renewal changes and issue membership refunds through [platform admin](platform-admin.md); the owner-facing page does not offer proration or automatic plan switching. Existing paid tiers without a matching new billing record are protected from accidental duplicate checkout and require reconciliation.

## Shared rate limits

These use the existing PostgreSQL limiter, with hashed subjects and quotas shared across application replicas. Responses include `429` and `Retry-After`; missing/unavailable limiter storage returns `503` before provider work.

| Endpoint | Per trusted IP | Per restaurant |
| --- | --- | --- |
| Checkout | 60 / 10 minutes | 5 / 10 minutes |
| Verify | 60 / 10 minutes | 30 / 10 minutes |
| Status | 180 / 10 minutes | 60 / 10 minutes |
| Cancel renewal | 60 / 10 minutes | 5 / 10 minutes |
| Webhook | 600 / minute | Signature and provider association required |
| Scheduled worker | 2 / minute globally | Bearer secret required |

Configure hosting-level protection for traffic rejected before it reaches Next.js. Never rotate away the original account credentials while pending subscriptions still reference that key ID. Monitor failed webhook deliveries and worker failures; expired access reconciliation depends on the scheduled worker.

## Verification

```powershell
node --test tests/subscriptions.test.cjs tests/rate-limiting.test.cjs tests/payment-integration.test.cjs
node tests/subscriptions-browser-qa.cjs
pnpm typecheck
pnpm build
```

The server tests use isolated PostgreSQL and a local HTTP provider fixture. The browser checks mock checkout/API responses and send no real payments or OTP emails.

Provider documentation: [subscription integration and signature verification](https://razorpay.com/docs/payments/subscriptions/integration-guide), [subscription creation and upfront add-ons](https://razorpay.com/docs/api/payments/subscriptions/create-subscription), [subscription workflow](https://razorpay.com/docs/payments/subscriptions/workflow), and [subscription webhooks](https://razorpay.com/docs/webhooks/subscriptions).
