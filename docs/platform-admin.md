# WIIT platform administration

`/admin` is a separate workspace for platform operators. It uses the existing email OTP sign-in and a server-only list of approved Supabase Auth user IDs. Restaurant owners, staff, anonymous visitors and users who set an `is_admin`/`super_admin` metadata field cannot access its APIs or database functions.

## Activate

1. Install the base schema and existing rate-limiting/subscription migrations first. Then apply **`supabase/phase-platform-admin.sql`** in the Supabase SQL Editor. It can be repeated. Apply it after `phase-subscriptions.sql` because it wraps the original billing function to add price snapshots, billing history and planned changes. If the subscription migration is reapplied later, reapply the platform-admin migration after it. Finally apply **`supabase/phase-service-access.sql`**, after every installed optional module migration. Install it before deploying service controls: protected services fail closed if their access configuration cannot be verified. Reapply it last whenever another module migration replaces functions or policies. See [service access setup](service-access.md).
2. Find each approved operator in **Supabase → Authentication → Users**. Copy its UUID into the server environment, separated by commas:

   ```dotenv
   SUPER_ADMIN_USER_IDS=APPROVED_SUPABASE_USER_UUID
   ```

   Use actual UUIDs, not emails. Add the same value to production hosting configuration when deploying, and restart the application after changing it. The local allowlist is in ignored `.env.local`; it is not committed. Remove an ID to revoke that account's admin access. Every page and API checks the verified Supabase session; authentication is never simulated by a query parameter or a browser flag.
3. Configure the WIIT Razorpay keys, webhook secret and Standard/Premium plan IDs from [subscription setup](subscription-setup.md). Restaurant food payments remain separate. Add `refund.created`, `refund.processed` and `refund.failed` to the WIIT subscription webhook subscriptions at `/api/subscriptions/webhook`.
4. Schedule `POST /api/admin/health/jobs` every minute with `Authorization: Bearer CRON_SECRET`. Keep the existing `/api/subscriptions/jobs` schedule as well. The health job performs read-only database, Razorpay and Brevo checks; it does not send emails or create payments. Worker health uses successful subscription-job events, so configure that scheduler before expecting a healthy worker result.
5. Sign in using the approved account at `/login?next=/admin`, then open `/admin`. Without the migration the workspace reports that admin data is unavailable; it does not invent records. API authorization remains restricted even before the migration is installed.

The approved local account was looked up through Supabase's admin API before its UUID was added locally. No invitation or OTP email was sent during implementation. Production environment updates and SQL installation remain deployment steps.

## Workspace

| Area | Available operations |
| --- | --- |
| Overview | Restaurant and paid-membership counts, active recurring value, new contact queries, registration trend, latest service checks and recently connected restaurants. |
| Restaurants | Search/filter, owner email, current access tier, public-menu status, membership history, suspend/reactivate public menu and export the current list page. Suspension does not cancel subscription billing. |
| Subscriptions | Current price snapshot, provider state, paid-through date, pending next plan, recent provider payments, change plan at renewal and cancel renewal. |
| Plans & pricing | Configure included services independently for Free, Standard and Premium; publish Standard/Premium pricing versions after verifying the Razorpay plan; review prior prices. |
| Refunds | Issue a partial/full refund for a captured WIIT membership payment, track pending/processed/failed requests and retry the same operation safely. Signed provider refund events update its state. |
| Contact inbox | Read queries, filter/search, assign a query to yourself, add internal notes and mark new/open/resolved/spam. This does not send a customer reply. |
| Activity & logs | Immutable admin audit records and operational events for billing, email notifications and scheduled subscription jobs. |
| Service health | Observed database/payment/email/worker health, manual checks, incident creation and an investigation timeline with investigating/identified/monitoring/resolved states. |

The UI supports light/dark mode, mobile navigation, paginated lists of 30 records, CSV export of the current page and a 60-second refresh while visible. Export values that could be spreadsheet formulas are escaped.

## Plan changes and pricing

Changes requested through **Change at renewal** use Razorpay's `schedule_change_at: cycle_end`. The server validates the target published plan and reserves the operation before contacting Razorpay. The existing tier and price remain in force until the new period has a verified captured payment. A scheduled change has no immediate charge and does not reapply an initial setup fee.

Razorpay can reject plan updates for unsupported mandate/payment-method combinations. A definitive rejection clears the pending change and leaves the existing plan intact. An uncertain response remains pending; retry the existing operation from the membership details. Do not create a replacement subscription to recover an uncertain update.

Publishing prices changes **new checkouts** and the public pricing page. Existing subscriptions keep their recorded monthly/setup amounts. They change only when an administrator explicitly schedules a new version. Pricing versions retain their provider plan ID and history. No manual tier editor bypasses billing verification.

For Premium at **₹4,599 initially, then ₹2,999/month**, create a Razorpay monthly INR plan for **299900 paise**. In **Plans & pricing → Premium → Publish pricing version**, enter monthly **2999**, one-time setup **1600** and that plan's `plan_...` ID. The app adds setup once during checkout. Do not create a recurring ₹4,599 plan for this offer. Existing installations must publish the new version here; rerunning SQL deliberately preserves the current published prices. Fresh installations use the new amounts as defaults. Existing memberships need a separate **Change at renewal** action to adopt the new monthly rate.

## Refunds

Only captured WIIT membership payments are refundable here. A server lookup verifies the payment's invoice and subscription before reserving the amount. Database serialization bounds concurrent reservations, and every provider POST uses the stored operation UUID as `X-Refund-Idempotency`. Retries keep the same payment, amount and body. Another approved administrator can reconcile the same stored operation.

A network timeout is displayed as pending, not as a completed refund. The refund list and subscription details let the operator retry the same request. Signed refund webhooks fetch the provider's current refund state before updating the operation. A full refund of the current verified period removes that period's paid access; a partial refund does not shorten it. A membership refund does not implicitly cancel future renewal: use **Cancel renewal** separately when needed.

Admin billing actions require an action reason and a review checkbox. All mutations and sensitive detail views are audited. Request handling can take time while the provider responds; the billing route permits up to 120 seconds, subject to the deployment's execution limits. Refreshing or retrying must reuse the recorded operation rather than creating a fresh refund.

## Health and logs

Checks distinguish `operational`, `unavailable`, `degraded`, `not_configured`, `not_checked` and stale results. An authenticated Razorpay API response does not prove a customer checkout or webhook delivery succeeded. A Brevo account response does not prove inbox delivery. Database failure can prevent saving checks; the admin error/stale state is then the available signal.

The incident timeline is internal. No public status page, customer broadcast or external alert recipient is configured. Full hosting request logs, all browser errors and external uptime history must still be obtained from the hosting/monitoring provider; the activity view contains the structured events this application records. Health history is retained for 30 days. Audit records are not automatically deleted or edited. Payment totals describe the verified payments recorded after tracking was installed, with the latest payment backfilled when an existing subscription is reconciled.

Admin reads are limited to 180/user/10 minutes and writes to 30/user/10 minutes, with separate IP budgets. Billing actions have an additional 10/user/10-minute budget. Live health probes are limited globally to one/minute, shared with the scheduled health job. Limits use the existing PostgreSQL-backed limiter; `429` responses include `Retry-After`, and an unavailable limiter fails closed.

## Verification

```powershell
pnpm test:admin
pnpm test:services
pnpm test:admin:browser
pnpm test:subscriptions
pnpm typecheck
pnpm build
```

Tests use isolated PostgreSQL, actual route handlers/React components and a local HTTP provider fixture. They cover access rejection, database grants, versioning, next-renewal changes, refund retries and provider events, audit records, queries, incidents, rate limits and six viewport sizes. They do not alter production restaurants or issue real refunds.

Provider references: [subscription changes](https://razorpay.com/docs/api/payments/subscriptions/update-subscription), [idempotent refunds](https://github.com/razorpay/markdown-docs/blob/master/api/refunds/normal-refunds-idempotent.md).
