# Technical KT for a junior developer

Source inspected: commit `4cbea80`, 12 November 2026. This handover covers implementation, file ownership, dependencies, verified gaps and delivery priorities. It deliberately skips a product introduction.

## 1. Establish the local baseline

The source of truth for versions and commands is [package.json](../package.json), not the older stack description in the README.

| Area | Current implementation | What you need to understand |
| --- | --- | --- |
| Application | Next.js **15.5.25**, App Router, React 18 | Server Components load initial data; client components own interaction; `route.ts` exports HTTP handlers. |
| Language | TypeScript, strict mode | `@/` resolves to the repository root. Route `params`, `searchParams`, and `cookies()` are asynchronous in the current code. |
| Data/auth/storage | Supabase Postgres, Supabase Auth, Supabase Storage | Ownership checks in TypeScript and row-level security (RLS) in SQL both matter. Important workflows use PostgreSQL functions through `.rpc()`. |
| Styling | Tailwind CSS 3 plus global CSS | The stylesheet import order in `app/layout.tsx` affects every route. |
| Payments | Separate restaurant and WIIT Razorpay integrations | Food-bill checkout/refund and monthly Standard/Premium membership checkout are implemented. Membership activation requires the [subscription migration, keys, plans, webhook and scheduler](subscription-setup.md). |
| OCR | PaddleOCR JS 0.4.2, ONNX Runtime Web 1.24.3 | Owner-triggered browser worker; large static runtime assets prepared before dev/build. Gemini is a separate, optional server reader. |
| Test tools | Node test runner, PGlite, Playwright | Unit/API/database tests and browser QA scripts are different commands with different coverage. |
| Package management | `pnpm@11.24.0` | Prefer the declared manager and `pnpm-lock.yaml`. An npm lockfile also exists; avoid updating both accidentally. |

The inspection environment used Node `v22.15.1`. Existing dependency installation was used; a fresh frozen install was not rerun during this KT.

```powershell
pnpm install --frozen-lockfile
# Create .env.local from .env.local.example if it does not already exist.
# Configure a development Supabase project and install its required SQL modules.
pnpm dev

pnpm typecheck
pnpm lint
node --test tests/*.test.cjs
pnpm build
pnpm start
```

`dev` and `build` run `scripts/prepare-menu-ocr.cjs` first. A first preparation downloads model archives; the browser later loads roughly 64.5 MiB of uncompressed reader assets only when scanning. `app/layout.tsx` also uses `next/font/google`, so clean builds need access to their font dependencies or an appropriate build cache. These are practical clean-machine/CI dependencies.

`next.config.js` separates `.next-dev` from `.next`, sets security headers, configures remote images, and gives versioned OCR files immutable caching. Treat `.next`, `.next-dev`, `node_modules`, `.pnpm-store`, `tsconfig.tsbuildinfo`, ignored `artifacts/*`, and generated `public/menu-ocr/paddle-0.4.2/` as generated output.

## 2. Read the trust boundaries before changing a feature

| File | Responsibility | Rule for changes |
| --- | --- | --- |
| [types/index.ts](../types/index.ts) | Shared restaurant, category, dish, ingredient and menu data shapes | A TypeScript interface does not migrate the database or validate an HTTP request. Update all three layers when needed. |
| [lib/supabase-server.ts](../lib/supabase-server.ts) | Cookie-based Supabase client on the server | Used for the current user's session and RLS-limited operations. |
| [lib/supabase-browser.ts](../lib/supabase-browser.ts) | Browser client for auth/Realtime | Only public URL and anon-key configuration belongs here. |
| [lib/supabase.ts](../lib/supabase.ts) | `server-only` anonymous/admin factories | `supabaseAdmin()` uses the service-role key and bypasses ordinary RLS. Its callers must supply the missing authorization checks or call guarded SQL functions. |
| [middleware.ts](../middleware.ts) | Refresh session cookies; redirect anonymous `/dashboard` and `/staff` requests | Its matcher does **not** protect `/api`. Every private API must authenticate independently. |
| [lib/menu-api.ts](../lib/menu-api.ts) | `getOwnedRestaurant()`, unsafe-request rejection, database error mapping | Derive owner restaurant ID on the server; never trust a submitted restaurant ID for owner writes. |
| [lib/request-security.ts](../lib/request-security.ts) | Streamed JSON/form byte limits, local throttling, IP helper | JSON defaults to 32,000 actual bytes. Local Maps are per process, not deployment-wide counters. |
| [lib/staff-server.ts](../lib/staff-server.ts) | Authenticate staff and validate requested restaurant UUID | The SQL entry point rechecks current team membership and permissions. A valid UUID alone grants no access. |
| [lib/auth-redirect.ts](../lib/auth-redirect.ts) | Safe post-login return paths | Preserve internal-path validation when changing `next` handling. |

Owner lookup commonly uses `.eq('owner_id', user.id).limit(1).maybeSingle()`. The current owner dashboard implicitly chooses one restaurant. A multi-restaurant owner selector would require explicit tenant context across these callers.

Important distinctions:

- The anon key is intended for public/browser use under RLS. The service-role key is server-only.
- `restaurant_team` grants operational application access. `employees` stores HR records. Creating an employee does not create a login or grant a waiter/cashier role.
- Owner/staff email OTP and customer loyalty phone OTP use different flows. Loyalty uses a separate `wiit-loyalty-auth` cookie so trying a card does not replace the owner session.
- Public bill/order URLs contain bearer tokens: possession of the link grants its limited view. Public responses must use narrow projections, never raw staff records.
- `tableIpHash()` trusts only the configured proxy path and hashes the address. The older general `clientIp()` helper reads `X-Forwarded-For`; that deployment boundary needs review for other public endpoints.

## 3. Important files by technical workflow

### Authentication and initial provisioning

Read `app/(auth)/login/page.tsx` and `app/api/auth/request-otp/route.ts`, then `app/api/auth/verify-otp/route.ts`. Login requests Supabase email OTP; verification establishes cookies. `app/(auth)/register/page.tsx` reuses the login page.

`app/dashboard/setup/page.tsx` submits to `app/api/restaurants/route.ts`. That handler validates profile fields and creates a restaurant with `tier: 1`; it does not seed categories or dishes. `app/dashboard/layout.tsx` mounts the owner notification provider when an owner restaurant exists. `components/dashboard/DashboardRouteShell.tsx` controls the shared dashboard shell.

### Menu CRUD, inventory and CSV

| Start here | Next files | Persistence / relevant constraints |
| --- | --- | --- |
| `app/dashboard/menu/page.tsx` | `components/dashboard/MenuManager.tsx` | Server loads categories/dishes; client owns forms and local state. Important empty-data bug described below. |
| `app/api/menu/categories/route.ts` | `lib/menu-validation.ts`, `lib/menu-api.ts` | Name, sort order, ownership; deleting a category leaves dishes uncategorized. |
| `app/api/menu/dishes/route.ts` | `lib/menu-validation.ts` | Name 120 chars, description 500, finite bounded prices, availability and tenant-scoped category lookup. |
| `app/api/menu/csv/route.ts` | `lib/menu-csv.ts` | Import up to 500 rows/1 MiB, append dishes, create missing categories; export escapes CSV data. |
| `components/dashboard/IngredientsManager.tsx` | `app/api/inventory/ingredients/route.ts`, `app/api/inventory/recipes/route.ts` | Ingredient stock and dish recipes. Stock changes are manual; ordering/payment does not deduct ingredients. |

CSV import creates categories and dishes in separate requests with a best-effort category delete after a dish insert failure. Unlike AI publish, this is not one database transaction. A process failure between operations can leave partial work.

### Public rendering and design editing

The entry point is [app/menu/[slug]/page.tsx](../app/menu/[slug]/page.tsx). It loads an active restaurant, ordered categories, available dishes, add-ons and optional loyalty program, then chooses a renderer:

```text
menu_presentation == basic  -> components/menu/BasicMenu.tsx
template in A/B/C/D         -> components/menu/MenuDocument.tsx
otherwise                  -> MenuTier3 / MenuTier2 / MenuTier1 by tier
```

This precedence is important: editing `MenuTier3.tsx` will not change a normal A/B/C/D template page.

| File | What to change here |
| --- | --- |
| `components/menu/MenuDocument.tsx` | Shared template document, cover, flowing dish/category content, closing page. |
| `components/menu/BasicMenu.tsx` | Photo-studio/basic menu appearance, dish portions and optional photos. |
| `lib/menu-layout.ts` | Category grouping, order, presentation/artwork selection. |
| `lib/menu-design.ts` | Template defaults, normalized design settings, copy/size controls. |
| `lib/menu-fonts.ts` | Font choices, stylesheet URLs, CSS custom properties. |
| `lib/menu-portions.ts`, `lib/menu-review.ts` | Half/Full grouping, stable review keys and invalidation rules. |
| `components/dashboard/MenuTemplateEditor.tsx` | Draft/saved state, undo history, recovery, dirty navigation protection, uploads and iframe updates. |
| `app/dashboard/menu-preview/page.tsx` | Owner-authenticated preview data. |
| `components/dashboard/TemplateEditorPreviewBridge.tsx` | Preview `postMessage` listener; checks both origin and source. |
| `app/api/settings/route.ts` | Server validation and persistence of profile, presentation-related template settings, QR and publishing fields. |
| `app/api/settings/logo/route.ts`, `app/api/settings/template-image/route.ts` | Authenticated uploads; depend on storage setup in phase 5. |
| `app/menu-design-system.css`, `app/menu-editor.css`, `app/templates.css`, `app/category-layouts.css` | Shared current styles plus older template styles. Check the rendered branch and cascade before editing. |

Other template-specific components still exist under `components/menu/`. Follow imports from the active entry point before assuming one owns the live layout. `lib/tier.ts` declares capabilities/add-on helpers but is not a complete enforced entitlement system.

### Orders and table approval

```text
CustomerMenuActions.tsx
  -> lib/order-request.ts: persist/reuse idempotency key
  -> POST /api/public/orders
  -> orders_submit_table RPC (legacy fallback: orders_submit)
  -> SQL validates stored dish prices and guest/table permission
  -> transaction: order + items + applicable kitchen/visit links
  -> limited public token response
```

Read these files together:

- `components/menu/CustomerMenuActions.tsx`: customer quantities, form and submit handling.
- `lib/order-request.ts`: the same unchanged draft reuses the same request key after a failed response/reload. Changed draft gets a new key.
- `app/api/public/orders/route.ts`: validates origin/body/quantities, derives browser proof, invokes guarded SQL. Never accept a browser total or `approved: true` flag.
- `supabase/phase-order-reliability.sql`: authoritative submission engine, request fingerprints, legal transitions, version checks and order audit.
- `lib/orders.ts`: transition map and error mapping. Main sequence: `pending -> confirmed -> preparing -> ready -> completed`, with allowed cancellation paths and required cancellation reasons.
- `app/api/orders/route.ts`, `app/api/staff/orders/route.ts`: owner/staff transition calls to `orders_change`.
- `lib/order-feed.ts`, `components/dashboard/OrdersBoard.tsx`: 50-row cursor pagination, active/history views, five-second refresh.
- `app/order/[token]/page.tsx`, `components/menu/CustomerOrderTracker.tsx`, `app/api/public/orders/[token]/route.ts`: narrow customer tracking, not the staff feed.

Table approval is a separate opt-in path:

```text
table QR -> TableVerification.tsx -> /api/public/table-access
  -> table_access_guest -> pending code + HttpOnly browser cookie
staff TableAccessPanel.tsx -> /api/table-access -> table_access_staff
  -> approval bound to browser hash + table + current open visit
public ordering -> guarded SQL checks that association again
```

`lib/table-access-server.ts` owns cookie naming, token/IP hashing, proxy handling and response privacy. `supabase/phase-table-access.sql` owns shared rate counters, expiry, revocation and guest/order binding. A four-digit displayed code is not the browser proof. Visit transfer/closing revokes approval; table-billing state can also prevent additions.

### Staff authorization, billing and reporting

| File group | Responsibility |
| --- | --- |
| `components/staff/TeamManager.tsx`, `app/api/team/route.ts` | Owner assigns verified existing accounts to restaurant roles. |
| `app/staff/page.tsx`, `app/staff/[restaurantId]/page.tsx`, `components/staff/StaffWorkspace.tsx` | Staff workspace selection and role-specific interface. |
| `supabase/phase-staff-permissions.sql` | `team_context`, `team_admin`, `team_workspace`, `team_order`, permission helpers and permission-aware overrides of existing functions. |
| `components/billing/PosDashboard.tsx` | Bills, tables, kitchen, cash, refund and closing UI. |
| `app/api/billing/route.ts`, `app/api/staff/billing/route.ts` | Authenticate owner/staff and use common billing handlers. |
| `lib/billing-api.ts` | Validate action/data payloads, request keys and amounts; invoke `pos_owner_action`; reconcile refunds. |
| `lib/pos.ts` | Bill/settings types, integer-paise conversion, INR formatting, India business date. |
| `lib/pos-payments.ts` | Restaurant merchant configuration, provider requests and signature-related helpers. |
| `lib/pos-server.ts` | Service-role gateway RPC, safe public bill projection, refund verification/recovery. |
| `app/api/public/billing/checkout/route.ts`, `app/api/public/billing/verify/route.ts` | Server-created checkout and captured-payment verification. |
| `app/api/payments/razorpay/webhook/[restaurantId]/route.ts` | Signed provider events routed to the correct merchant/outlet. |
| `supabase/phase-pos.sql` | Invoices, immutable snapshots, payments, refunds, credit notes, tables/visits, kitchen, daily close and gateway transactions. |
| `lib/reporting.ts`, `supabase/phase-reporting.sql`, `app/dashboard/analytics/page.tsx` | Financial reporting from recorded collections/refunds; order value is a separate metric. |
| `components/billing/CustomerBill.tsx`, `Receipt.tsx`, `BillQr.tsx` | Customer checkout presentation and printable bill/QR. |

Role rules worth memorizing: kitchen cannot access phone/financial data; cashier cannot refund or run financial reports/closing; manager can perform those operations; owner controls settings/team. SQL checks role membership on every operation, including already signed-in revoked staff.

Money rules worth memorizing:

1. Menu/order prices use decimal currency amounts; billing fields ending `_paise` use integer minor units. Do not mix them.
2. Order status, kitchen status and payment status are separate state machines.
3. A browser checkout success callback does not prove capture. Verify signature and server-fetched merchant/order/amount/currency/capture state.
4. The server snapshots bill lines and seller/tax details. Changing menu data must not rewrite issued invoices.
5. Keep request keys across retries. Never blindly repeat an uncertain refund POST; recover the original provider reference.
6. Report received money from payments minus processed refunds, not from `orders.total`. Preserve outstanding and overpaid balances separately.

### Notifications

`components/notifications/NotificationProvider.tsx` is mounted by owner/staff layouts. It owns authenticated inbox synchronization, Realtime signal subscriptions, recovery refresh, preferences and audio coordination. `NotificationCenter.tsx` and `NotificationDetail.tsx` render the inbox/detail experience.

The backend chain is `app/api/notifications/route.ts` -> `lib/notification-server.ts` -> RPCs defined in `supabase/phase-notifications.sql`. SQL stores a durable event/outbox and per-recipient state. Marking a personal notification read does not accept an order or stop operational reminders.

`app/api/notifications/jobs/route.ts` -> `lib/notification-worker.ts` processes due reminders, dispatch and push leases. It requires a 32+ character `CRON_SECRET`, called every minute. `scripts/notification-worker.cjs` is a development scheduler client; committing the route does not create a production scheduler.

`lib/notification-push-client.ts`, `app/api/notifications/push/route.ts` and `public/notifications-sw.js` own push registration/display. The service worker revalidates the signed-in user/restaurant permission; push payloads use opaque IDs. It is a notification worker, not an offline application cache. Without scheduler configuration, reminders, push and retention cleanup do not run.

### OCR/AI draft import

The entry point is `components/dashboard/AiMenuImporter.tsx`; `MenuReviewWorkspace.tsx` handles the review experience.

```text
local photo -> dynamically loaded lib/menu-ocr-client.ts
  -> browser worker -> text/coordinates/hashes
  -> /api/menu/ai (JSON) -> lib/menu-ocr.ts -> editable draft

optional online photo -> /api/menu/ai (multipart)
  -> lib/ai-menu-server.ts -> Gemini -> editable draft

owner review -> validated PATCH -> ai_menu_publish RPC
  -> one SQL transaction appends categories/dishes and optional design
```

`lib/ai-menu.ts` defines draft/style validation. `lib/menu-portions.ts` and `lib/menu-review.ts` preserve portions and reviewed-item identity. `supabase/phase-ai-menu.sql` owns job isolation, reservation/idempotency/quotas, completion and atomic publishing. `phase-ai-menu-design.sql` and `phase-ai-menu-scan-limits.sql` upgrade older installed functions.

Changing draft validation usually also requires changing its SQL validation and tests. An extracted price or dietary label can remain unconfirmed; do not invent values to force publication. Local originals stay on the device; the optional online mode sends photos to its provider. Public menu rendering must never initialize OCR or call an AI provider.

### Loyalty, employees and supporting endpoints

| Module | Files | Important boundary |
| --- | --- | --- |
| Loyalty | `components/loyalty/*`, `lib/loyalty.ts`, `lib/loyalty-server.ts`, `app/api/loyalty/{auth,card,manage}/route.ts`, `supabase/phase-loyalty.sql` | Manual owner awards/redemptions and phone-authenticated customer wallet exist. Automatic verified-payment awards and refund reversal are not integrated. |
| Employee directory | `app/dashboard/employees/page.tsx`, `components/dashboard/EmployeeDirectoryV2.tsx`, `app/api/employees/route.ts` | This page renders **V2**; editing the older `EmployeeManagement.tsx` will not change it. |
| Employee workspace | `app/dashboard/employees/layout.tsx`, `EmployeeWorkspaceTabs.tsx`, `EmployeeOperations.tsx` | Layout supplies shared sections; client portals target `.ems-header`/`.ems-main`. DOM class changes can break these integrations. |
| Attendance and leave | `app/api/attendance/route.ts`, `app/api/leave-requests/route.ts`, `AttendanceReport.tsx`, `LeaveBalances.tsx` | Basic attendance, reports, leave decisions and balance configuration already exist; old UI text saying they are future work is stale. |
| Public leave | `app/leave/[slug]/page.tsx`, `app/api/public/employee-leave/route.ts` | Uses name/code/phone matching, not verified employee login. |
| HR storage/payroll | `app/api/employees/photo/route.ts`, `EmployeePhotoManager.tsx`, `PayrollCostCard.tsx`, `app/api/payroll-pin/route.ts` | Employee photos are private signed URLs. Payroll PIN is UI privacy, not a separate owner authorization boundary. |
| Other HR operations | `app/api/departments/route.ts`, `app/api/outlets/route.ts`, `app/api/performance-reviews/route.ts`, `supabase/phase-employee-management.sql` | Performance has a write endpoint/schema, but a complete review workflow is not wired into the active workspace. Payroll/documents/announcements tables alone do not constitute delivered features. |
| Contact | `components/marketing/ContactForm.tsx`, `app/api/contact/route.ts` | Separate Brevo notification integration; inspecting it does not require sending a message. |
| Feedback/visits | `app/api/public/feedback/route.ts`, `app/api/public/visit/route.ts` | Public writes require bounded validation and throttling; feedback can create owner notifications. |

## 4. Database installation and change discipline

There is no checked-in automated migration runner or migration history configuration. Files under `supabase/` are SQL scripts, with dependency-sensitive function replacements. Do not run them alphabetically.

| Dependency group | Files / order |
| --- | --- |
| Base | `schema.sql` for a fresh database only. It contains ordinary `create table`, so do not re-run it on an existing installation. |
| Menu/settings upgrades | `phase-3-menu-management.sql`, `phase-4-ingredients.sql`, `phase-5-settings.sql`, `phase-menu-modes.sql`, as required by the installed schema. Phase 5 adds template settings and logo storage setup absent from the bare base. |
| HR | `phase-employee-management.sql` after base; creates employee-related tables, RLS and private photo storage. |
| Orders/POS/staff/table verification | `phase-9-analytics-orders.sql` -> `phase-order-reliability.sql` -> `phase-pos.sql` -> `phase-reporting.sql` -> `phase-staff-permissions.sql` -> `phase-table-access.sql`. |
| Loyalty | `phase-loyalty.sql` after base; also configure Supabase Phone Auth/SMS and the activation flag. |
| OCR/AI menu | Current `phase-ai-menu.sql` after base. Use `phase-ai-menu-design.sql` / `phase-ai-menu-scan-limits.sql` when upgrading older installations. |
| Notifications | `phase-notifications.sql` after the order/POS/staff/table chain and HR if used. Optional source triggers attach to tables present at migration time; reapply appropriately when enabling those modules later. |

Re-running order reliability can replace authorization helpers. Follow it with the documented staff/table-access scripts; do not assume each SQL file is independent. The notification migration also adds order feed/tracking functions used by current UI/API code.

For any data-changing feature: check schema, constraints, RLS policies, function `EXECUTE` grants, service-role-only entry points and storage policies. `SECURITY DEFINER` functions must keep their explicit authorization and controlled search path. Verify deployed policies separately; a local SQL file is not proof it was installed remotely.

Storage prerequisites: `restaurant-logos` is created by phase 5; `employee-photos` is created by the HR script. README instructions reference a `dish-models` bucket, but the source does not provide a complete owner media-upload pipeline for it.

## 5. Configuration and operational dependencies

Use [.env.local.example](../.env.local.example) for variable names. Do not copy real `.env.local` values into a KT, issue, screenshot or client module.

| Variables | Used for / condition |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Core browser/server session clients. |
| `SUPABASE_SERVICE_ROLE_KEY` | Trusted public-order writes, table proof fallback secret, payment gateway RPCs, AI completion and notification jobs. Server-only. |
| `NEXT_PUBLIC_BASE_URL` | Public application/QR origin configuration where consumed. |
| `POS_RAZORPAY_ACCOUNTS` | JSON keyed by restaurant UUID, containing that restaurant's merchant key ID/secret/webhook secret. Server-only. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_STANDARD_PLAN_ID`, `RAZORPAY_PREMIUM_PLAN_ID` | WIIT membership subscriptions. Configure matching test/live keys and monthly provider plans; see [subscription setup](subscription-setup.md). Keep these separate from the restaurant merchant mapping. |
| `TABLE_ACCESS_HASH_SECRET`, `TABLE_ACCESS_TRUSTED_IP_HEADER` | Optional separate table HMAC secret and trusted-proxy configuration. |
| `LOYALTY_PHONE_AUTH_ENABLED` | Enable only with working Supabase Phone Auth/provider configuration. |
| `GEMINI_API_KEY`, `GEMINI_MENU_MODEL` | Optional online reader; local OCR does not require these. |
| `CRON_SECRET`, `NOTIFICATION_WORKER_ORIGIN` | Authenticated notification scheduler/worker invocation. |
| `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` | Optional stable VAPID configuration for background notifications. |
| `BREVO_*`, `CONTACT_NOTIFICATION_EMAIL` | Contact-form transactional notification. |

## 6. Pending work and recommended priority

`P0` blocks the affected basic workflow or a safe rollout. `P1` follows those blockers. `P2` is subsequent hardening/feature delivery. Source findings below are inspection results; deployment status is explicitly distinguished from them.

| Priority / owner | Task and evidence | Acceptance criteria |
| --- | --- | --- |
| **P0 / junior with review** | **Fix empty-menu onboarding.** `app/dashboard/menu/page.tsx:23` sets sample preview when both categories/dishes are empty. It passes demo mode to `MenuManager`, whose category/dish save and CSV handlers return early. Inventory shares the same gate. Setup creates only a restaurant. | A fresh owner creates the first category, dish and ingredient through normal UI; CSV import works; reload/public menu shows saved data; explicit demo preview stays read-only. Add focused regression coverage. |
| **P0 for HR / junior with review** | **Fix empty employee directory.** `app/dashboard/employees/page.tsx:31` activates demo when all queried HR collections are empty; V2 disables Add Employee. Creating a department can indirectly escape the condition, but direct first-employee creation is blocked. | An empty HR workspace offers first-employee creation without seeding unrelated records; save/reload works; explicit `?demo=1` is isolated. |
| **P0 before rollout / lead or backend + QA** | **Reconcile migrations, environment and deployed revision.** Repository readiness notes record older hosted routes/migrations as missing; notification notes explicitly say production installation was pending. Those notes are historical, and no current remote state was checked here. | Record current deployed commit; compare target schema/functions/grants/storage; back up and apply reviewed upgrades; verify owner/staff/public paths and cross-tenant rejection on staging before release. |
| **P1 / junior + backend review** | **Separate database errors, true empty state and explicit demo.** Menu/employee queries destructure data while discarding query errors. An unavailable table/policy/network failure can be presented as sample data. | Database failure shows an actionable unavailable/setup state; legitimate zero rows show editable empty state; sample data requires explicit preview intent. |
| **P1 / backend + operations** | **Complete production payment/notification validation.** Local fixture tests do not prove real checkout, captured/refunded provider ledger, webhook delivery, Realtime, device push or scheduled execution. | Staging checkout/capture/replay/refund reconciles once; scheduler runs each minute; reminder/escalation, revoked access and closed-tab push work on target devices; record a supervised printer/cash/service pilot separately. |
| **P1 before multi-instance rollout / backend** | **Shared abuse protection and stronger employee identity.** `createRateLimiter` is process-local; public leave trusts employee details. Table/AI SQL already have some durable budgets, so preserve those. | Other abuse-sensitive public/auth routes enforce shared limits and trusted proxy rules; leave requests require verified employee identity with tenant scoping. |
| **P1 before selling paid plans / lead + backend** | **Activate and validate subscription billing.** `/plans` now has checkout, verification, webhooks, cancellation, scheduled expiry and shared rate limits. Install `phase-subscriptions.sql` and configure the provider using [the setup guide](subscription-setup.md). Review capability enforcement across APIs, storage and rendering separately. | Verify real test-mode activation/renewal/cancellation, webhook replay, scheduled expiry and protection against direct owner tier updates before live rollout. |
| **P1 if media/3D plans are promised / frontend + backend** | **Finish media authoring/render integration.** Dish CRUD has no image/video/model write fields. Standard A/B/C/D selects `MenuDocument`, whose dish renderer omits video/3D; legacy tier renderers exist separately. | Owner can upload/manage permitted media; files are validated and tenant-scoped; actual active templates display entitled media; lower plans cannot bypass checks. |
| **P1 for HR correctness / backend + frontend** | **Finish leave lifecycle and date consistency.** Approval immediately sets `employees.status='on_leave'`, including future leave; no linked restoration/balance accounting workflow was found. The page uses UTC date slicing while client attendance uses local calendar dates. | Future leave does not alter today's status; transitions/balance usage are transactional and retry-safe; cancelled/reversed decisions reconcile; one explicit outlet/business timezone drives server/client date boundaries. |
| **P1 / backend** | **Make CSV import atomic and retry-safe.** Category insert, dish insert and compensating cleanup are separate requests. | One failed import leaves no partial categories/dishes; retry after lost response does not duplicate rows; test concurrent imports and tenant boundaries. |
| **P1 delivery plumbing / junior + lead** | **Add one automated check entry point and CI.** `package.json` has many targeted scripts but no aggregate `test` script; no checked-in CI workflow was found. | Frozen pnpm install, typecheck, lint, complete `*.test.cjs` suite and build run on a clean environment; required browser suites run for affected workflows; artifacts are retained on failure. |
| **P2 / backend** | **Connect stock and loyalty to verified financial/order events.** Inventory remains manual. Loyalty awards are manual; bill payment/refund integration is absent. | Define the stock consumption/restoration event; persist idempotent inventory movements; link verified customer identity and bill/payment to stamps; refunds reverse eligible awards exactly once. |
| **P2 / frontend + backend** | **Finish remaining HR workflows.** Performance write endpoint and payroll/documents/announcements tables are partial foundations; incidents are placeholder UI. | Each approved feature has usable UI/API, tenant permissions, persistence, audit rules and tests; remove stale placeholders for already delivered leave/attendance functionality. |
| **P2 / junior with review** | **Reduce maintenance debt.** Large UI/SQL files, compressed one-line code, global style overlap, manual shared types, existing lint warnings, and two lockfiles increase change risk. | Refactor one workflow at a time behind existing behavior checks; generate/check DB types, resolve lifecycle/accessibility warnings, standardize package management, and plan migration away from deprecated `next lint`. |
| **P2 / operations** | **Operational monitoring, retention and scale.** Worker logs exist, but deployment monitoring/runbooks and AI-job retention remain incomplete operational work. Some analytics queries are unpaginated. | Alert on failed/backlogged notifications and unreconciled payments; define AI-job retention; aggregate/paginate analytics at realistic volumes; record backup/restore and deployment recovery steps. |

Do not start by rewriting billing SQL, adopting a new frontend framework, or adding another visual template. Assign the new developer the small onboarding/error-state changes first; require experienced review for authorization, financial ledgers and migrations.

## 7. Verification, debugging and junior delivery sequence

### Checks actually run for this handover

| Command | Result on 12 November 2026 |
| --- | --- |
| `node --test tests/*.test.cjs` | **160 passed, 0 failed, 0 skipped**; 115 top-level tests, 160 including nested cases; approximately 110 seconds. |
| `npm run typecheck` | Passed. |
| `npm run lint` | Passed with existing image, React-hook/lifecycle and accessibility warnings; `next lint` emits a deprecation notice. |
| `npm run build` | Passed, including OCR preparation, compile, type/lint stages and static-page generation. |
| Fresh install, browser QA, remote DB/policies, real provider/device checks | Not rerun/verified in this handover. |

PGlite tests execute SQL in isolated PostgreSQL instances, with synthetic Supabase auth roles. API/provider fixtures exercise handlers and local transports. Browser QA scripts often bundle actual components with fixture auth/data and local API routing; do not describe them as proof of the real deployed Next/Supabase/provider environment. Type checking is separate because test loaders transpile TypeScript without performing a complete type check.

Useful targeted commands are `pnpm test:security`, `test:readiness`, `test:table-access`, `test:notifications`, `test:ai-menu`, `test:loyalty`, `test:loyalty:db`, `test:pos` and `test:pos:db` (each after `pnpm`). Some test files have no named script; the wildcard command includes them. Browser commands include `test:dashboard:browser`, `test:pos:browser`, `test:service-shift`, `test:table-access:browser`, `test:notifications:browser`, `test:ai-menu:browser` and `test:menu-ocr:browser`. They require Playwright/Chromium; OCR browser QA also needs its runtime assets.

When debugging, trace one failing operation through these layers in order:

1. Identify the actual `page.tsx` and rendered component, including demo and template branches.
2. Inspect the browser request body, HTTP status and JSON response; check whether a request was sent at all.
3. Open the route handler and verify session, origin, tenant lookup and input validation.
4. Find the table operation or RPC name, then locate its **latest** SQL definition across migrations.
5. Check RLS/grants, transaction/version/idempotency rules and required configuration.
6. Reproduce in an isolated fixture; add a regression for the real failure condition; run the affected suite plus typecheck/build as appropriate.

An HTTP 503 can mean missing module/schema/configuration, not merely a broken button. A 409 commonly means stale version, duplicate request conflict or an invalid workflow transition. A 403 can originate from request-origin rejection or database authorization. Preserve the distinction in the UI.

Suggested first five working sessions:

1. Read trust-boundary files and trace category creation end to end; run the existing local checks. Explain why middleware does not authorize the API.
2. Reproduce/fix first-category/first-dish creation in a genuinely empty tenant, with isolated explicit demo mode and a focused regression.
3. Fix first-employee creation and error-versus-empty handling. Verify no demo employee IDs reach live write APIs.
4. Add the aggregate test command/CI and reconcile setup documentation with the actual framework and SQL prerequisites.
5. Shadow a lead on staging migration reconciliation and payment/notification verification. The junior records evidence and owns small fixes; the lead reviews financial/authorization changes.

The developer is ready to own a small feature when they can explain its page -> component -> API -> RPC/table -> RLS path, identify which data comes from the session versus the request, and demonstrate both the successful operation and its forbidden/retry/error paths.

Operational references: [billing setup](billing-setup.md), [service-shift readiness](service-shift-readiness.md), [table verification](table-verification.md), [notifications](notifications.md), [AI import](ai-menu-integration.md), [loyalty guide](stamp-card-guide.md), and [security notes](../SECURITY.md). Their dated deployment results are historical evidence, not a current production health check. The README's Next.js 14 description and some module-future wording need correction. `docs/menu-system-audit.md` also points to `docs/menu-system-qa.md`, which was not present in this checkout.
