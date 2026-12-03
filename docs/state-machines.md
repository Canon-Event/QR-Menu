# State-machine inventory

Repository audit: commit `4cbea80`, 12 November 2026. This inventory models **48 active state-machine families**, plus **3 schema-only lifecycles**. It includes existing explicit transition engines where they interact with implicit machines. The count describes useful workflow models, not the number of React state variables or every possible combination of their values.

## 1. Scope and how to read this inventory

The audit covered 194 TypeScript/TSX files under `app`, `components`, `lib` and `middleware.ts`, the SQL modules under `supabase`, and the first-party notification/OCR workers. A literal-import graph found 53 files using React state: 49 reachable from application entry points and 4 without an application import path. Conditional legacy renderer branches count as reachable. Vendor internals, generated bundles and test-fixture-only state are excluded.

**Implicit** means the state is inferred from booleans, nullability, records, amounts, timestamps or scattered callbacks. **Hybrid** means there are named status values but the complete lifecycle also depends on other fields or code. **Guarded** means legal transitions are already checked centrally. An enum or SQL `CHECK` limits values; it does not by itself restrict the edge from one value to another.

Inferred labels below, such as “settled” or “retryable”, are explanatory names. They are not necessarily strings stored by the application. Several machines have parallel regions: notification read state and business actionability, for example, are independent.

| Group | Models | Main state holders |
| --- | --- | --- |
| Identity, ordering and money | A01–A15 | Sessions, restaurant/team rows, orders, table visits, invoices, checkouts and refunds |
| Notifications, inventory and loyalty | A16–A26 | Outbox timestamps, inbox reads, reminder stages, push leases, quantities, stamps and rewards |
| Import, HR and public requests | A27–A36 | Scan jobs, draft review, editor snapshots, HR records and request budgets |
| Client orchestration | U01–U12 | Request flags, retry keys, timers, browser permissions, audio, service workers and UI selections |
| Schema-only lifecycle vocabulary | S01–S03 | Subscriptions, payroll runs and document expiry |

The strongest existing transition checks are in order, kitchen, table-access, loyalty and payment SQL. There is no central machine library coordinating all of these workflows.

## 2. Identity, ordering and financial machines

### A01 — Owner/staff email authentication [hybrid]

**State:** email entry → sending OTP → code entry/cooldown → verifying → authenticated navigation. A failed response returns to an editable step; changing email returns to email entry. Session expiry/sign-out is a separate Supabase event.

**Guards and effects:** email/code validation, busy flag and 30-second resend timer; successful verification sets the session and redirects to a safe return path. A rejected `fetch` can currently bypass the busy reset.

**Sources:** `app/(auth)/login/page.tsx:14`, `app/api/auth/request-otp/route.ts`, `app/api/auth/verify-otp/route.ts`, `middleware.ts`, `lib/auth-redirect.ts`.

### A02 — Owner provisioning, empty data and demo mode [implicit]

**State:** signed out → authenticated without restaurant → setup submitting → restaurant created → empty editable workspace, in the intended flow. Current menu/HR loaders instead map some empty datasets to read-only sample mode. Errors can also collapse into that branch.

**Guards and effects:** owner lookup selects one restaurant; creation inserts a restaurant, not its first dish/employee. Demo handlers reject writes. This creates an empty → demo → cannot create → still empty loop.

**Sources:** `app/dashboard/setup/page.tsx:36`, `app/api/restaurants/route.ts:31`, `app/dashboard/menu/page.tsx:23`, `app/dashboard/employees/page.tsx:30`, `components/dashboard/MenuManager.tsx:63`, `EmployeeDirectoryV2.tsx:11`.

### A03 — Restaurant publication and feature gates [implicit, parallel regions]

**State:** active/inactive publication; `view_only`/`ordering`; `template`/`basic` presentation; billing disabled/enabled; kitchen disabled/enabled; waiter approval disabled/enabled. These are independent dimensions, not one linear setup stage.

**Guards and effects:** enabling waiter approval requires ordering and a table; changing that setting revokes sessions. Public order SQL checks active status and menu mode; billing/kitchen operations check their own settings. Standard template selection can bypass the legacy tier renderer branch.

**Sources:** `app/api/settings/route.ts`, `app/menu/[slug]/page.tsx:73`, `supabase/phase-pos.sql:260`, `supabase/phase-table-access.sql:130`.

### A04 — Staff membership and role access [implicit]

**State:** no membership → active role → role changed or revoked → regranted. Owner is derived from restaurant ownership, not a staff role value. Verified email is a prerequisite, not an invitation state.

**Guards and effects:** only owner can grant/revoke; grant requires an already verified auth user. Regrant upserts `active=true`. Every SQL operation rechecks current membership; revocation affects an existing signed-in session. Employee-directory status is unrelated.

**Sources:** `supabase/phase-staff-permissions.sql:19`, `:39`, `lib/staff-server.ts`, `components/staff/TeamManager.tsx`.

### A05 — Order submission and uncertain-response recovery [implicit]

**State:** editable cart → submitting → committed/navigate, or failed/unknown outcome → retry. Unchanged normalized draft and table context reuse a request key; changing the draft creates a new key. A lost response does not mean no order exists.

**Guards and effects:** server/SQL validates tenant, menu mode, stored prices, availability and guest proof. The transaction creates order/items and applicable kitchen/visit/phone links; duplicate submission returns the original token. Browser storage is cleared only after success.

**Sources:** `lib/order-request.ts:3`, `components/menu/CustomerMenuActions.tsx:28`, `app/api/public/orders/route.ts`, `supabase/phase-order-reliability.sql:26`, `supabase/phase-table-access.sql` (`orders_submit_table`).

### A06 — Service-order lifecycle [guarded]

**State:** `pending → confirmed → preparing → ready → completed`; each nonterminal stage can move to `cancelled`. Completed/cancelled are terminal through the guarded RPC.

**Guards and effects:** matching version, authorized role and valid edge; cancellation needs a reason. Same-status retry returns the current record before version checking. Changes increment version and append audit history. Cancellation also cancels an unfinished kitchen ticket; it does not refund money.

**Sources:** `lib/orders.ts:3`, `supabase/phase-order-reliability.sql:69`, `supabase/phase-pos.sql:479`, `app/api/orders/route.ts`.

### A07 — Kitchen-ticket lifecycle [guarded, with an external transition]

**State:** absent → `queued → preparing → ready → served`. Kitchen actions allow cancellation from queued/preparing. Separately, order cancellation can move queued, preparing **or ready** to cancelled.

**Guards and effects:** billing/kitchen enabled, authorized role, version match and cancellation reason. Ticket creation is idempotent per order. Ready emits a service alert; served/cancelled removes pending reminders. Kitchen progress does not advance the service-order status automatically.

**Sources:** `supabase/phase-pos.sql:365`, `:371`, `:465`, `:479`; `supabase/phase-notifications.sql:179`.

### A08 — Table occupancy and visit lifecycle [implicit]

**State:** table free → open visit → open at another table after transfer → closed visit. Re-seating creates a new visit; it does not reopen the previous row.

**Guards and effects:** `closed_at IS NULL` means open; a partial unique index prevents two open visits at one table. Closing requires noncancelled orders invoiced/settled and kitchen tickets finished. Closing/transferring revokes guest phone sessions. Paying a bill alone does not free a table.

**Sources:** `supabase/phase-pos.sql:79`, `:345`, `:350`; `supabase/phase-table-access.sql` (`table_access_close_visit`).

### A09 — Guest phone approval [hybrid with clock-derived states]

**Stored state:** `pending → approved`, with either state able to become `revoked`. **Effective state:** additionally `scan_required`, `unavailable`, `expired`; client adds loading/offline/error/cooldown conditions.

**Guards and effects:** pending code expires after five minutes; approval expires after eight hours and requires the exact live visit/table. Approval is bound to an HttpOnly-cookie hash. Visit changes, setting changes or another-table scans revoke access. Clock expiry does not require changing the stored enum. A fresh scan creates a new session instead of reviving a revoked proof.

**Sources:** `supabase/phase-table-access.sql:56`, `:71`, `:122`, `lib/table-access-server.ts`, `components/menu/TableVerification.tsx:6`.

### A10 — Order-to-invoice allocation [implicit]

**State:** unallocated order → active invoice association → inactive association after full-credit/void action → eligible for a new invoice. The invoice remains in history.

**Guards and effects:** one active bill association per order; issuance snapshots noncancelled, unbilled orders. The void action releases links. A refund-created credit note does not itself execute that link-release update, so credited money and released order allocation are distinct states.

**Sources:** `supabase/phase-pos.sql:33`, `:111`, `:272`, `:304`, `:210`.

### A11 — Invoice settlement, credit and overpayment [implicit, ledger-derived]

**State:** issued/unpaid, partly paid, settled, partly/fully credited; overpayment is another dimension. There is no authoritative bill `status` column representing this whole model.

**Derivation:** adjusted invoice = total − credits; net receipts = payments − processed refunds; due = max(adjusted invoice − net receipts, 0); overpaid = max(net receipts − adjusted invoice, 0). Partial credit and partial payment can coexist. Late captures can create overpayment. Refund processing may also create a credit, so “refund always reopens the balance” is incorrect.

**Sources:** `supabase/phase-pos.sql:170`, `:205`, `components/billing/CustomerBill.tsx:47`, `lib/reporting.ts`.

### A12 — Checkout reservation and provider-order attachment [hybrid]

**State:** absent → `creating → ready`, or `creating → failed` after definitive rejection. A timeout leaves a creating attempt with unknown provider outcome; retry reconciles by receipt instead of repeating POST. A new reservation can replace a definitively failed attempt.

**Guards and effects:** bill balance, merchant key and amount; unique bill/request key. A captured checkout remains `ready`: capture is represented in the payment ledger. Current client retains a failed attempt's request key and can become trapped on HTTP 409; isolated reproduction is in section 6.

**Sources:** `supabase/phase-pos.sql:48`, `:393`, `app/api/public/billing/checkout/route.ts:20`, `components/billing/CustomerBill.tsx:10`.

### A13 — Payment authorization, capture and reconciliation [implicit distributed protocol]

**State:** checkout opened → provider outcome unknown/authorized → verified captured → recorded, with delayed verification/replay paths. Provider failure/dismissal is not equivalent to changing a local captured-payment row.

**Guards and effects:** callback signature, server-fetched capture, expected order/merchant/amount/currency; webhook signature and matching checkout. Capture inserts one payment per provider reference, updates derived settlement, and may enqueue an overpayment alert. An early webhook before attachment returns retryable failure rather than silently settling.

**Sources:** `app/api/public/billing/verify/route.ts:22`, `app/api/payments/razorpay/webhook/[restaurantId]/route.ts`, `supabase/phase-pos.sql:432`, `lib/pos-payments.ts`.

### A14 — Refund reservation and reconciliation [hybrid]

**State:** absent → `pending → processed` or `failed`. Unknown network outcome remains pending. Provider updates can change a nonprocessed failed row back to pending or processed; **processed is absorbing** under provider updates. Cash refunds process inside the local transaction.

**Guards and effects:** reserved refundable amount, merchant/reference/amount checks and role permission. Retries use the same request key; unknown provider POSTs are reconciled with GET. Processing records its timestamp, financial credit when applicable and audit; failure can enqueue an alert.

**Sources:** `supabase/phase-pos.sql:328`, `:442`, `lib/pos-server.ts:28`, `lib/billing-api.ts:32`.

### A15 — Business-day cash closing [implicit]

**State:** no closing record → recorded closing, with balanced/variance derived from counted versus expected cash. Later financial activity can diverge from that saved snapshot.

**Guards and effects:** authorized role, valid nonfuture India business date and one closing per outlet/date. Records a report snapshot and may emit a cash-discrepancy event. There is no reopen/edit-closing transition in the current action handler; recording a closing does not freeze future ledger writes.

**Sources:** `supabase/phase-pos.sql:101`, `:379`, `supabase/phase-notifications.sql:208`, `components/billing/PosDashboard.tsx` (`Closing`).

## 3. Notification, inventory and loyalty machines

### A16 — Durable notification outbox [implicit]

**State:** enqueued/due → dispatching transaction → processed, or retry scheduled → due again. Derived from `processed_at`, `available_at`, `attempts` and `last_error`; there is no outbox status enum.

**Guards and effects:** per-restaurant dispatch lock, dedupe key and current recipient permissions. Dispatch atomically creates inbox/delivery rows, signals recipients and marks processed. Exceptions back off up to an hour. Failed unprocessed events remain retryable; only processed history is pruned after 90 days.

**Sources:** `supabase/phase-notifications.sql:24`, `:128`, `:278`, `lib/notification-worker.ts`.

### A17 — Personal unread state and business actionability [implicit, parallel regions]

**State:** unread → read through `read_at`; independently actionable ↔ no longer actionable according to the current resource. The related resource can also disappear or the recipient lose access.

**Guards and effects:** personal/tenant permission, successful authorized detail rendering or explicit mark-read. Opening the bell does not read messages. Mark-all uses a cursor cutoff so later arrivals stay unread. Reading an order alert does not accept the order or cancel reminders.

**Sources:** `supabase/phase-notifications.sql:112`, `:245`, `components/notifications/NotificationOpened.tsx`, `NotificationDetail.tsx`.

### A18 — Pending-order reminder escalation [implicit numeric/timed machine]

**State:** stage 0 waiting → stage 1 reminder → stage 2 escalation → bounded repeat stages → removed/exhausted. Downtime can skip directly to the highest applicable stage. Disabled reminders defer their next check.

**Guards and effects:** scheduler, order still pending, kitchen not served/cancelled, configured age thresholds and repeat cap. Acceptance/cancellation or terminal kitchen progress removes the job. Stage-specific dedupe prevents duplicate alerts. Read state is irrelevant.

**Sources:** `supabase/phase-notifications.sql:54`, `:165`, `:278`, `app/api/notifications/jobs/route.ts`.

### A19 — Push delivery and lease recovery [hybrid]

**State:** `pending → sending → sent`; transient send failure returns to pending/backoff. Expired sending lease permits reclaim as sending. Alternatives: skipped, failed, or expired subscription response.

**Guards and effects:** two-minute lease/token, five-attempt cap, freshness, unread/actionable event, live authorization and preferences. HTTP 404/410 marks delivery expired and removes the subscription; old/resolved/read events are skipped. Stale lease completions cannot overwrite a newer claim. HTTP success means provider acceptance, not proven on-screen display.

**Sources:** `supabase/phase-notifications.sql:65`, `:354`, `:373`, `lib/notification-worker.ts:15`.

### A20 — Browser/device push registration [implicit distributed machine]

**State:** unsupported or permission default/denied/granted; separately no browser subscription → browser subscription → server-bound device/user → renewed/detached/expired. Per-restaurant push preference is another region.

**Guards and effects:** secure context, user gesture, correct worker, VAPID setup, authenticated registration and device limit. Logout/account change detaches local registration; SQL authorizes every display. Rebinding cannot retain another account's access. Registration can succeed before preference save fails, so those steps are not one transaction.

**Sources:** `lib/notification-push-client.ts:1`, `supabase/phase-notifications.sql:330`, `components/notifications/NotificationProvider.tsx:133`.

### A21 — Inventory availability and low-stock episodes [implicit]

**State:** inactive, active/healthy, active/low, active/out-of-stock. Threshold membership is computed from `is_active`, quantity and low-stock threshold; zero stock is a UI substate of low stock.

**Guards and effects:** owner stock/recipe updates. Entering low from inactive/healthy emits an alert; staying low does not repeatedly emit. Replenishment rearms a later low-stock episode; changing threshold can also cross the boundary. Orders/payments do not currently deduct stock.

**Sources:** `components/dashboard/IngredientsManager.tsx:92`, `app/api/inventory/ingredients/route.ts`, `supabase/phase-notifications.sql:190`.

### A22 — Loyalty program launch, pause and rule locking [implicit]

**State:** never launched → enabled/launched → paused ↔ enabled again. Rules unlocked → locked after the first member exists is an independent, effectively permanent region in the delivered workflow.

**Guards and effects:** `enabled`, sticky `launched_at` and member existence. SQL prevents rule changes after membership begins. Pausing stops new joins/awards but does not erase existing rewards. Customer access is retained for previously launched programs.

**Sources:** `supabase/phase-loyalty.sql:120`, `:136`, `components/loyalty/LoyaltyDashboard.tsx`, `app/menu/[slug]/page.tsx`.

### A23 — Customer loyalty identity and joining [implicit]

**State:** phone auth unavailable, anonymous phone entry → OTP sent/cooldown → verifying → authenticated without card → joining → wallet member; sign-out returns to anonymous. Error and loading regions overlay these stages.

**Guards and effects:** separate loyalty session cookie, confirmed phone, enabled program and active restaurant. Joining is unique per restaurant/customer. Customer card QR identifies membership for the authenticated counter; it is not a login proof or award instruction.

**Sources:** `components/loyalty/CustomerRewards.tsx:13`, `app/api/loyalty/auth/route.ts`, `app/api/loyalty/card/route.ts`, `lib/loyalty-server.ts`.

### A24 — Loyalty member progress [implicit, timed aggregate]

**State:** empty/collecting → target reached/reward issued → new collection cycle; inactivity makes unfinished progress effectively expired. New qualifying purchases extend progress expiry, not an already issued reward's expiry.

**Guards and effects:** minimum spend, owner authority, request-key/bill dedupe and member locks. UI shows expired progress immediately by clock; SQL materializes available-stamp expiry when awarding the next purchase. Reward creation consumes the target stamps atomically. Reversal recalculates progress.

**Sources:** `supabase/phase-loyalty.sql:167`, `lib/loyalty.ts` (`walletProgress`), `components/loyalty/StampCard.tsx`.

### A25 — Individual loyalty stamp [hybrid]

**State:** `available → consumed`, `available → expired`, and reversal to `reversed`. Reversing a consumed stamp can revoke its unredeemed reward and return the other consumed stamps to available or expired, depending on member expiry.

**Guards and effects:** tenant/owner, member/reward lock order and reversal reason. A stamp supporting an already redeemed reward cannot be reversed. A repeated reversal returns a duplicate result. Available/expired visual state can differ from the persisted status before lazy expiry runs.

**Sources:** `supabase/phase-loyalty.sql:46`, `:167`, `:229`, `components/loyalty/CustomerRewards.tsx`.

### A26 — Loyalty reward [implicit timestamps]

**State:** ready → redeemed, revoked or expired. Status is projected from `revoked_at`, `redeemed_at`, `expires_at`; the helper gives precedence to revoked, then redeemed, then expiry.

**Guards and effects:** redeem requires an unredeemed/unrevoked/unexpired reward and a request key; replay with the same redemption key succeeds once. A supporting-stamp reversal revokes only an unredeemed reward. Pausing the program does not block existing valid reward redemption.

**Sources:** `supabase/phase-loyalty.sql:33`, `:203`, `:229`, `lib/loyalty.ts` (`rewardStatus`).

## 4. Import, editing, HR and public-request machines

### A27 — Durable menu-extraction job [hybrid]

**State:** absent → `processing → ready` or `failed`; ready/unpublished → published via non-null `published` JSON. Discard also maps ready/unpublished to failed. A processing row older than 90 seconds is treated as stale on retry without changing its enum; unpublished ready jobs older than seven days stop appearing in resume queries.

**Guards and effects:** owner, upload fingerprint, request ID, quotas, service-role completion, valid reviewed publish and one transaction. Published replay returns the saved result. Published is not a fourth enum value; stale and resume-expired are projections.

**Sources:** `supabase/phase-ai-menu.sql:11`, `:24`, `:59`, `:71`, `:85`, `:118`; scan-limit/design upgrade scripts; `app/api/menu/ai/route.ts`.

### A28 — Scan client, worker and cached observations [implicit]

**State:** no photos → photos selected → runtime loading → worker ready/init → sequential page recognition → observations retained → draft saving → draft ready. Errors/cancellation/timeout terminate the worker; save retry can reuse observations without rescanning. Reader selection is device/online.

**Guards and effects:** file limits, one scan, cooldown, abort signal, boot/request deadlines and request fingerprint. Worker assets use cache-hit/miss/fetch/cache-write paths. A browser abort does not prove a server extraction job was cancelled; those are separate machines.

**Sources:** `components/dashboard/AiMenuImporter.tsx:130`, `lib/menu-ocr-client.ts:23`, `public/menu-ocr/loader-v1.js`.

### A29 — Draft review and publication [implicit, parallel regions]

**State:** per group incomplete → ready to confirm → reviewed → invalidated by relevant edits. Workspace shows upload/review/publish stages; draft clean/dirty/saving/saved is separate; publication is idle/submitting/succeeded/failed.

**Guards and effects:** group identity includes name/category/portion prices/diet; changed identity invalidates the review key. Final publishing validates the complete draft and explicit owner confirmation. Per-item review progress and the final `reviewed` boolean are different checks; do not assume the server enforces each UI review step.

**Sources:** `lib/menu-review.ts:4`, `components/dashboard/MenuReviewWorkspace.tsx:23`, `AiMenuImporter.tsx:170`, `:190`, `app/api/menu/ai/route.ts:89`.

### A30 — Design draft, saved snapshot and live appearance [implicit]

**State:** clean → dirty → saving → clean/error-retained-draft; undo/reset can return to clean. Recovery candidate → restored/discarded. Separately a saved design may be active or inactive; valid/invalid style controls the preview fallback.

**Guards and effects:** template editor derives dirty by snapshot comparison and saves normalized settings. AI studio has its own dirty flag, save operation and last-valid preview. Draft-save, live-style save, publication and immediate logo update are different persistence actions. Saving a nonactive template does not activate it.

**Sources:** `components/dashboard/MenuTemplateEditor.tsx:14`, `:32`, `:88`, `MenuTemplateGallery.tsx:29`, `AiMenuImporter.tsx:34`, `:170`, `:211`.

### A31 — Employee availability [hybrid with missing edge rules]

**State:** `active`, `on_leave`, `inactive`. Employee PATCH can assign any valid value. Leave approval also sets on_leave, independently of requested dates and previous employee state.

**Guards and effects:** tenant/owner and enum validation, but no centralized transition table. Availability affects attendance lists and the active-only payroll base. There is no date-driven return-to-active transition in the inspected code.

**Sources:** `supabase/phase-employee-management.sql:6`, `app/api/employees/route.ts`, `app/api/leave-requests/route.ts:5`, `app/api/payroll-pin/route.ts:35`.

### A32 — Leave request and employee side effect [hybrid, incompletely guarded]

**State:** `pending → approved/rejected` in the intended UI. Actual PATCH has no current-status condition: approved ↔ rejected and repeated decisions are accepted, with a fresh decision timestamp.

**Guards and effects:** owner/tenant and target enum. Approval updates the leave row, then separately updates employee status; the second write's error is ignored. Public submission checks overlaps before insertion, without a single atomic exclusion rule. Balance usage, effective leave dates and employee restoration are not coordinated.

**Sources:** `app/api/leave-requests/route.ts:4`, `:5`, `app/api/public/employee-leave/route.ts`, `supabase/phase-employee-management.sql:26`.

### A33 — Daily attendance and correction [hybrid, replaceable classification]

**State:** unmarked → present/absent/late/half_day/leave; later upsert can replace that status. Check-in missing/present and check-out missing/present are additional dimensions. Correction metadata is another dimension, not a separate attendance status.

**Guards and effects:** employee/date uniqueness, tenant, valid time format, bounded overtime. There is no enforced check-in → check-out progression. Server UTC date slicing and client local dates can select different records around midnight.

**Sources:** `supabase/phase-employee-management.sql:20`, `app/api/attendance/route.ts`, `components/dashboard/EmployeeOperations.tsx:19`, `app/dashboard/employees/page.tsx:16`.

### A34 — Contact submission and email notification [hybrid with split outcomes]

**State:** UI `idle → sending → success/error`. Server flow is validate → database saved → email attempted → sent/not sent. Saved-but-email-failed returns successful storage with a warning, not a complete rollback.

**Guards and effects:** validation, honeypot and local throttle. Database and email are not atomic and there is no durable email-retry job here. Retrying a successfully saved message can create another submission. The honeypot also returns success without storage by design.

**Sources:** `components/marketing/ContactForm.tsx:6`, `app/api/contact/route.ts:14`, `:47`, `supabase/schema.sql:98`.

### A35 — Feedback submission and case handling [partially implemented hybrid]

**State:** client editing → submitting → done/error; new database row starts `new`. Schema also allows `in_progress`, `resolved`, `closed`, and notification actionability treats the first two as outstanding.

**Guards and effects:** rating/category/message validation and public throttling; poor ratings enqueue owner alerts. No delivered owner API/UI transition handler for the remaining case statuses was found, so the schema vocabulary is broader than the implemented journey.

**Sources:** `components/feedback/FeedbackForm.tsx`, `app/api/public/feedback/route.ts`, `supabase/phase-employee-management.sql:98`, `supabase/phase-notifications.sql:121`.

### A36 — Request budgets, cooldowns and expiry [implicit timed family]

**State:** available budget → consumed budget → blocked until reset → available. Capacity-exhausted local Map also fails closed. AI reservations have per-minute/per-day limits; table approval has durable per-scope budgets; OTP/forms/polling also use process-local limits.

**Guards and effects:** count, window expiry, scope key, trusted IP and `Retry-After`. Browser cooldown is presentation, not authority. A failed attempt may still consume durable budget; restarting one process resets its local Map but not SQL counters.

**Sources:** `lib/request-security.ts:2`, `supabase/phase-table-access.sql:42`, `supabase/phase-ai-menu.sql:24`, `phase-ai-menu-scan-limits.sql`, login/loyalty/importer/table UI timers.

## 5. Client orchestration and interaction machines

### U01 — Async loading, saving and CRUD editor family [implicit]

**State:** initial/loading → loaded-empty/loaded-data/error; create/edit → submitting → success/error → editable again. Busy, error, message and selected-record fields are parallel variables across many components. Switching from edit to create or closing a form is also a transition.

**Guards and effects:** disabled controls, tenant-derived endpoints, stale-response checks where present. Errors should preserve drafts and leave the machine operable. Some handlers lack rejection cleanup; some loaders collapse errors into empty/demo. See the complete file coverage below.

**Sources:** menu/inventory/settings/team/employee forms; `AttendanceReport.tsx`, `LeaveBalances.tsx`, `DepartmentOutletManager.tsx`, `EmployeePhotoManager.tsx`, `LoyaltyDashboard.tsx`, `StaffWorkspace.tsx`, `TableAccessPanel.tsx`.

### U02 — Invoice builder, preview and mutation retry keys [implicit]

**State:** editing bill draft → preview available → changed draft invalidates preview → issuing → selected issued invoice. Cash/refund/void have their own draft/confirmation/awaiting-provider states. Request-key maps retain ambiguous operations; successful/definitively rejected operations remove most keys.

**Guards and effects:** server recalculates amounts; busy prevents conflicting UI actions. Invoice `issueKey` is separate from the general key map and remains until success. Preserve the original draft while its outcome is uncertain; changing it under the same key can return an earlier issued invoice.

**Sources:** `components/billing/PosDashboard.tsx:36`, `:58`, `:59`, `:78`, `lib/billing-api.ts`.

### U03 — Polling, stale-data retention and recovery [implicit family]

**State:** idle → fetching → fresh; failure → stale-with-error/backoff → fetching; hidden tab pauses work; online/focus wakes it. Tracking terminal orders slows polling; a revoked/missing token stops polling and hides the order.

**Guards and effects:** request deadlines, aborts, generation/version counters and visible-tab checks vary by component. Customer tracking uses five-second active and 60-second terminal intervals; guest bills preserve their last receipt during outages. These connectivity states are distinct from business order/payment states.

**Sources:** `CustomerOrderTracker.tsx:9`, `OrdersBoard.tsx:11`, `PosDashboard.tsx:40`, `CustomerBill.tsx:12`, `TableVerification.tsx:9`, `CustomerRewards.tsx:31`.

### U04 — Notification connection and authorization recovery [implicit]

**State:** Connecting → Live or connected/polling → Reconnecting → restored; authorization failure → Access unavailable; account change → Signed out; unmount → disposed.

**Guards and effects:** refs track running/again/authorized/realtime/generation. Concurrent refresh requests coalesce; cursor catch-up and latest-page reconciliation are separate steps. HTTP 401/403 or auth change clears feed and disables audio/listeners; stale generations cannot repopulate it. Realtime is a wake-up hint, not the durable inbox.

**Sources:** `components/notifications/NotificationProvider.tsx:20`, `:26`, `:73`, `:95`.

### U05 — Audio activation and cross-tab sound ownership [implicit]

**State:** audio absent/suspended → running after gesture → suspended/closed. Separately an event cursor is unclaimed → claimed/audible or suppressed; Web Lock or localStorage lease elects a visible tab.

**Guards and effects:** persisted sound preference is insufficient without this tab's running AudioContext. Visibility, watermark and lease prevent duplicate sound. Blocked storage suppresses automatic playback. Logout suspends audio; unmount closes it. Multiple devices are independent.

**Sources:** `lib/notification-audio.ts:3`, `:21`, `components/notifications/NotificationProvider.tsx:124`.

### U06 — Native push display protocol [implicit]

**State:** push received → payload validated → cookie/role/preference authorization → foreground acknowledged/suppressed, duplicate/suppressed, or native displayed. Failed display removes the local dedupe claim. Click closes the notification and opens a safe internal route.

**Guards and effects:** current server check, live resource actionability, matching visible provider acknowledgment, IndexedDB/tag dedupe. A sent delivery does not guarantee this display machine shows anything. Worker install/activate are also lifecycle transitions; it does not implement offline page caching.

**Sources:** `public/notifications-sw.js:1`, `:33`, `supabase/phase-notifications.sql:384`.

### U07 — Iframe preview handshake and synchronization [implicit]

**State:** preview mounted/waiting → ready message received → current draft sent → subsequent draft updates applied; iframe remount/navigation starts another handshake. Preview width/fit modes are separate view state.

**Guards and effects:** both origin and source-window checks. Parent resends its latest draft on ready; child mutates preview-only data. A ready preview does not prove design persistence or live template activation.

**Sources:** `components/dashboard/MenuTemplateEditor.tsx:48`, `TemplateEditorPreviewBridge.tsx:10`, `DashboardTemplatePreview.tsx`, `app/dashboard/menu-preview/page.tsx`.

### U08 — Media/QR/font loading and degradation [implicit family]

**State:** absent/loading → loaded or failed/hidden/fallback. Optional menu image resets its failure flag when URL changes. QR generation resolves asynchronously with component-liveness checks where implemented. 3D uses Suspense while GLTF/environment load; the component has no local error boundary. Font-catalogue failure preserves built-in fonts.

**Guards and effects:** selected media availability, mounted component, source identity and optional fallback. A media modal can be open while its asset is still loading; it is not one ready boolean.

**Sources:** `MenuDocument.tsx:19`, `BillQr.tsx`, `OrderBillLink.tsx`, `Dish3DViewer.tsx`, `MenuTemplateEditor.tsx:78`, legacy `MenuTier2.tsx`/`MenuTier3.tsx`.

### U09 — Upload, attach and cleanup [implicit two-phase workflow]

**State:** no selection → selected/local preview → resizing where applicable → uploading → stored object → attached profile/design or cleanup attempted. Template artwork first uploads and only becomes a saved design after another explicit save. Private employee-photo URLs later expire.

**Guards and effects:** owner/tenant, MIME/size and storage policy. Logo/employee attachment failure attempts compensating deletion; it is not an atomic storage/database transaction. Employee replacement removes the old object after attachment. Removing a restaurant logo clears the reference without deleting old objects.

**Sources:** `app/api/settings/logo/route.ts:7`, `:16`, `app/api/settings/template-image/route.ts`, `app/api/employees/photo/route.ts`, `BasicMenuStyleEditor.tsx`, `MenuLogoControls.tsx`, `RestaurantLogoUploader.tsx`.

### U10 — Navigation, modal, pagination and confirmation family [implicit UI controls]

**State:** selected tab/view, modal closed/open with selected resource, cursor page/history stack, filter/search with page reset, cancellation confirmation awaiting reason, drawer/fullscreen focus ownership, theme light/dark. These are independent regions, not a single application lifecycle.

**Guards and effects:** role-filtered tabs, valid selected IDs, Escape/backdrop close, focus restoration, cursor availability, explicit destructive confirmation. Inputs such as names/search strings are payload data rather than separate machines. The coverage register lists every reachable React state file, including small controls.

**Sources:** `MenuReviewWorkspace.tsx`, `DashboardTemplateBrowser.tsx`, `MenuTemplateGallery.tsx`, `EmployeeWorkspaceTabs.tsx`, `NotificationCenter.tsx`, `OrdersBoard.tsx`, `StaffWorkspace.tsx`, `ThemeToggle.tsx`.

### U11 — Pricing mascot and reduced-motion interaction [implicit]

**State:** inactive → active plan with pointer/focus/touch mode → timed reaction → active without reaction → dismissed. Tooltip open/closed and reduced-motion preference are separate regions.

**Guards and effects:** pointer type, keyboard Escape, touch outside, motion media query and 450/650 ms timers. Preference changes stop live tracking while preserving navigation. This is an interaction machine, not a subscription-purchase workflow.

**Sources:** `components/marketing/PricingSection.tsx:114`, `:130`, `:138`, `:146`.

### U12 — Payroll PIN setup and reveal [implicit privacy workflow]

**State:** PIN unconfigured/configured; amount hidden → PIN prompted → verifying → revealed for page session, or rejected/rate-limited. Page remount hides it again; there is no automatic re-lock timer or in-place lock action in this card.

**Guards and effects:** owner authorization, six-digit PIN, scrypt hash comparison and attempt budget. Setting the PIN is an API action; reveal stores the amount in client state. This is UI privacy, not an independent salary-authorization boundary for the owner.

**Sources:** `components/dashboard/PayrollCostCard.tsx:4`, `app/api/payroll-pin/route.ts:19`, `:21`.

## 6. Couplings, confirmed defects and priorities

These workflows form interacting machines. Replacing everything with a single giant `status` would lose information.

```text
order committed ──> kitchen ticket, outbox event, reminder, visit link
order cancelled ──> unfinished kitchen cancelled; reminder removed
                    invoice/payment/refund remain separate

visit transferred/closed ──> guest proof revoked ──> new orders blocked
invoice issued ──> active order allocation; verified visit additions blocked
provider captured ──> payment row ──> balance/overpayment projection
refund processed ──> net receipts + possible credit-note projection

notification read ──> personal unread count only
order accepted ──> reminder stops, regardless of unread state
push sent ──> browser still decides whether it may display

stamp reversed ──> unredeemed reward revoked ──> other stamps released
draft edited ──> affected review key invalidated ──> re-review required
```

| Priority | Finding and confidence | Required transition repair |
| --- | --- | --- |
| P0 for onboarding | **Empty-data demo trap — source confirmed.** Menu and first-employee paths enter read-only sample mode. | Separate genuine empty, explicit demo and failed-load states; allow first-record creation. |
| P1 payments | **Definitively failed checkout retry trap — reproduced locally.** Provider rejection: 503; same key retry: 409; new key retry: 200. | Represent definitive rejection separately from uncertain outcome. Safely replace the failed attempt/key while preserving the key for ambiguous provider results. |
| P1 access/workflow | **Busy state never exits on rejected network requests — reproduced against extracted real handlers.** Login `sendCode`, setup `submit` and V2 employee `submit` all retained busy=true after rejected fetch. Login verification follows the same source pattern. | Add explicit failure/finally transitions. Retain payload and show retryable errors. Test transport rejection, not just HTTP error responses. |
| P1 HR | **Leave/employee machines are inconsistent — source confirmed.** Decision can flip approved/rejected; approval updates employee separately and immediately, even for future dates. | Guard expected source status/version, make linked changes transactional, define effective-date and cancellation/restoration rules. |
| P1 data integrity | **CSV import is a compensating workflow — source confirmed.** Categories and dishes are separate writes; cleanup is best effort. | Transactional import plus operation identity/replay semantics. Do not label every failed HTTP response “nothing imported.” |
| P1 operational | **Timers and leases require deployed workers — configuration not verified.** Notifications/reminders/retention need the scheduler, unlike foreground polling. | Monitor due jobs, lease expiry, oldest queue age and exhausted deliveries; verify actual scheduled execution and recovery. |
| P2 billing UX | **Issue key can outlive a changed bill draft — source risk.** Separate `issueKey` persists until success; server returns an existing bill for that key. | Preserve/reconcile the original operation while uncertain, then start a new draft/key deliberately. Do not silently treat an earlier bill as the newly edited draft. |
| P2 import UX | **Draft save acknowledgment can race newer edits — source risk.** `saveDraft` clears dirty after awaiting its snapshot save; review inputs are not all disabled during the request. | Use draft revision/save revision or snapshot comparison so a late acknowledgment cannot mark later edits saved. Add a delayed-save browser regression. |
| P2 feature completion | **Lifecycle vocabulary exceeds implementation.** Feedback management, subscriptions, payroll and document-expiry actions are incomplete/absent. | Build real guarded transitions and consumers before presenting their status options as delivered workflows. |

Local diagnostics performed for this audit used isolated PGlite and a local HTTP payment fixture. No real payment, email, remote migration or production write was performed. The rejected-fetch check executes the actual extracted handler bodies with a failing transport and records their busy state; it is not a full browser test. No runtime source was changed and the entire suite was not rerun for this documentation audit. The prior KT run recorded 160 passing tests; the existing checkout rejection test used fresh keys, which did not cover the same-key client path reproduced here.

Recommended sequence: fix onboarding and stuck-request transitions; fix payment retry semantics; define atomic leave transitions; then consolidate machine definitions and add boundary-focused coverage. A reducer/discriminated union is useful for coupled client states; authoritative financial/authorization guards must stay in PostgreSQL. Adopting a machine library is optional.

## 7. Coverage register, dormant models and implementation rules

### Complete reachable React-state coverage

Each row maps a file to the models above. Repeated fields such as error/busy are covered by U01; simple selections and open flags by U10. The table includes small controls so they are not mistaken for missing business machines.

| File (relative to app or components) | State-model coverage |
| --- | --- |
| `app/(auth)/login/page.tsx` | A01, A36, U01 |
| `app/dashboard/setup/page.tsx` | A02, A03, U01 |
| `app/menu/[slug]/components/MenuTier2.tsx` | Selected media modal: U08, U10; conditional legacy renderer |
| `app/menu/[slug]/components/MenuTier3.tsx` | Image/video/3D selection and modal: U08, U10; conditional legacy renderer |
| `billing/BillQr.tsx` | QR generation U08 |
| `billing/CustomerBill.tsx` | A11–A13, U03, U08 |
| `billing/OrderBillLink.tsx` | Absent/resolved bill token, async link discovery U08 |
| `billing/PosDashboard.tsx` | A07–A15, U01–U03, U10 |
| `dashboard/AiMenuImporter.tsx` | A27–A30, A36, U07–U10 |
| `dashboard/AttendanceReport.tsx` | A02, A33, U01, U10 (date range/filter) |
| `dashboard/BasicMenuStyleEditor.tsx` | A30, U09 |
| `dashboard/DashboardIdentity.tsx` | Anonymous/authenticated identity display: A01, U01 |
| `dashboard/DashboardTemplateBrowser.tsx` | Carousel bounds, selected dialog, loaded preview: U07, U10 |
| `dashboard/DashboardTemplatePreview.tsx` | Preview size/overflow measurement: U07 |
| `dashboard/DepartmentOutletManager.tsx` | A02, U01, U10; active outlet lifecycle is an enabled/disabled flag |
| `dashboard/EmployeeDirectoryV2.tsx` | A02, A31, U01, U10 |
| `dashboard/EmployeeOperations.tsx` | A32, A33, U01, U10 |
| `dashboard/EmployeePhotoManager.tsx` | U09, U10 |
| `dashboard/EmployeePortalLink.tsx` | Unmounted/portal target available: U10 |
| `dashboard/EmployeeWorkspaceTabs.tsx` | Selected workspace, portal target: U10 |
| `dashboard/IngredientsManager.tsx` | A21, U01, U10; recipe selection/edit snapshot |
| `dashboard/LeaveBalances.tsx` | A02, U01, U10; editable entitlement, not automatic leave accounting |
| `dashboard/MenuLogoControls.tsx` | U09 |
| `dashboard/MenuManager.tsx` | A02, U01, U10; dish available/unavailable flag |
| `dashboard/MenuReviewWorkspace.tsx` | A29, U10 |
| `dashboard/MenuTemplateEditor.tsx` | A30, U07–U10 |
| `dashboard/MenuTemplateGallery.tsx` | A03, A30, U07, U10 |
| `dashboard/OrdersBoard.tsx` | A06, U03, U10; cancellation reason and cursor stack |
| `dashboard/PayrollCostCard.tsx` | U12 |
| `dashboard/RestaurantLogoUploader.tsx` | U09 |
| `dashboard/SettingsManager.tsx` | A03, U01, U08, U10 |
| `dashboard/TemplateEditorPreviewBridge.tsx` | U07 |
| `employees/LeaveApplicationForm.tsx` | A32, U01 |
| `feedback/FeedbackForm.tsx` | A35, U01 |
| `loyalty/CustomerRewards.tsx` | A22–A26, A36, U03, U08, U10 |
| `loyalty/LoyaltyDashboard.tsx` | A22–A26, U01, U10 (member lookup, redeem/reverse confirmation) |
| `marketing/ContactForm.tsx` | A34 |
| `marketing/Navbar.tsx` | A01 identity, U10 mobile menu |
| `marketing/PricingSection.tsx` | U11, U10 tooltip |
| `menu/CustomerMenuActions.tsx` | A05, A09, U10 cart; visit record dedupe is by visitor/day |
| `menu/CustomerOrderTracker.tsx` | A06, A07, U03 |
| `menu/MenuDocument.tsx` | U08 optional artwork/QR |
| `menu/TableVerification.tsx` | A09, A36, U03 |
| `notifications/NotificationCenter.tsx` | A17, U01, U10 (bell, All/Unread, cursor history, preferences) |
| `notifications/NotificationProvider.tsx` | A20, U04–U06 |
| `staff/StaffWorkspace.tsx` | A04–A08, U01, U10; oral-order request identity |
| `staff/TableAccessPanel.tsx` | A09, A36, U01, U08, U10 (lookup match/approval/QR) |
| `staff/TeamManager.tsx` | A04, U01 |
| `ui/ThemeToggle.tsx` | U10 light/dark preference |

Additional state without `useState` includes all SQL machines, `NotificationOpened.tsx` (authorized-render → read mutation), `Dish3DViewer.tsx` (Suspense/load), `StarsBackground.tsx` (animation mount/frame/resize/unmount), the notification service worker, the OCR loader, retry refs, browser storage and timer callbacks. A search for React state alone would miss these.

Four React-state files had no literal import path from application entry points: `components/dashboard/EmployeeDemoNotice.tsx`, `EmployeeManagement.tsx`, `EmployeeMobileMenu.tsx`, `TemplatePreviewActions.tsx`. Their sample banners, legacy HR panel states, mobile-menu portal and DOM-discovered preview actions are dormant implementation, not additional live workflows. This is static reachability evidence, not a claim that arbitrary future dynamic loading is impossible.

### Schema-only lifecycle vocabulary

| ID | States or projection | Current implementation limit |
| --- | --- | --- |
| S01 subscription | Commented vocabulary `active`, `cancelled`, `past_due` in `supabase/schema.sql:79` | No subscription lifecycle handlers found; the column is not a delivered purchase/renewal machine. Tier values themselves are configuration/entitlement data. |
| S02 payroll run | `draft`, `finalized`, `paid` in `supabase/phase-employee-management.sql:79` | Tables/RLS exist, but no payroll finalization/payment API/UI was found. The payroll PIN card is U12, not this payroll-run lifecycle. |
| S03 employee document | Expiry could be projected from `expires_on` in `supabase/phase-employee-management.sql:81` | No delivered document upload/verification/expiry processor was found. An expiry column alone does not implement renewal notifications. |

Incident placeholders, performance score fields, pricing plan labels, currency choices, categories, employee shift labels, tax classes and chart filters are not additional guarded lifecycles merely because they offer multiple values. Performance has a write endpoint but no review approval/finalization transition graph.

### Rules for making these machines explicit

1. Record the owner of each state: database, browser, provider or clock. Never let a browser projection authorize a financial or staff operation.
2. Define events and source-state guards, including same-event retry, stale version, transport timeout, clock expiry and revocation. “Network error” must not imply rollback.
3. Use parallel state regions for independent facts: paid versus served, unread versus actionable, browser permission versus server subscription, saved design versus active template.
4. Attach operation identity to the submitted snapshot. Keep it for uncertain outcomes; replace it only after a definitive outcome and deliberate new operation.
5. Make coupled persistent transitions atomic where possible; otherwise name the intermediate and reconciliation states and monitor them.
6. Test forbidden edges, duplicate events, delayed/out-of-order provider responses, failed second writes, stale acknowledgments, expiry boundaries and revoked users.

Existing relevant suites include `order-reliability`, `pos-database`, `payment-integration`, `table-access-*`, `notifications-*`, `loyalty-*`, `ai-menu-*`, `menu-modes`, `staff-*` and `request-security` under `tests/`. They provide substantial coverage, but passing them is not proof that every combination of these interacting machines has been tested.
