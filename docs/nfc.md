# Signs and NFC

Apply `supabase/phase-nfc.sql` in the Supabase SQL Editor after the existing orders,
POS, staff permissions, rate limiting and table access migrations. The migration is
transactional and rerunnable. Do not rerun the base schema on an existing database.
Deploy the application after applying the migration.

Set `NEXT_PUBLIC_BASE_URL` to the production HTTPS origin (no path, query or trailing
configuration beyond the origin). See `.env.local.example` for the full environment.
It controls copied links, exports and redirect destinations. On hosted Vercel, a
missing or local value falls back to the project's stable production domain when
Vercel system environment variables are enabled. Save Production setting changes
and redeploy before copying new links. Keep this domain active:
a permanent path cannot survive losing its domain.

## Restaurant setup

1. Create tables under Billing & POS → Tables.
2. Open Dashboard → Table verification → Signs & NFC (also linked from QR settings).
3. Click Create missing table and general signs. This adds one sign per table and one
   general entrance/counter sign; repeating it does not duplicate or reset signs.
4. Copy each NFC link, or export the CSV for a tag-writing workflow.
5. Write the link as an **NDEF Website/URL record** using a compatible NFC writing app.
6. Download the sign QR as PNG or SVG and attach the NFC sticker to a sign labelled
   **Tap or scan to view menu**. QR and NFC share a permanent code, with `src=qr` and
   `src=nfc` respectively. Use an anti-metal tag when mounting directly on metal.
7. Mark the sign programmed. Test the assembled sign on iPhone and Android, verify the
   correct table, and tick each test checkbox. Both checks set the status to tested.
8. Only lock tags read-only once the URLs are final and verified. NTAG permanent locking
   cannot be undone. Regenerating a code requires reprinting QR and rewriting or replacing
   locked tags. Regeneration resets test results and requires explicit confirmation.

Owners manage signs; staff with existing table-management permission can retrieve
permanent links from the table verification panel. Missing links direct owners to setup.
Label edits do not change destinations. Disabled signs and deleted-table signs open
the general restaurant menu. Enabling preserves test flags; regeneration clears them.

## Daily service

NFC only opens a URL. The existing waiter approval flow is unchanged: seat guests/open
a visit, let each phone show its four-digit code, verify it in person, approve the phone,
and close the visit when guests leave. Codes expire in five minutes. Approved access
lasts up to eight hours and ends on closure or revocation. Merely knowing a sign URL
does not grant ordering approval. Browse-only menus need no approval.

Supported iPhones show a notification to tap. Android needs NFC enabled and usually an
unlocked screen; an open-link prompt may appear. No restaurant app is required. The
website needs internet access. Keep QR as a fallback for devices without NFC.
Platform references: [Apple](https://developer.apple.com/documentation/corenfc/adding-support-for-background-tag-reading),
[Android](https://developer.android.com/develop/connectivity/nfc/nfc),
[NXP locking](https://docs.nxp.com/bundle/NTAG213_215_216/page/topics/static_lock_bytes_ntag21x.html).

## Resolution and reporting

`/s/[code]` resolves the current slug and current table scan token on every request and
returns a non-cacheable 302. Unknown codes return a friendly 404. Deleted restaurants
have no destination. Unpublished menus follow the existing public menu availability
checks after redirect. Old `/menu/slug` and table URLs continue working.

Only `qr` and `nfc` are accepted as sign sources; other or missing sign sources become
`unknown`. Menu URLs without `src` record `direct`. Visits are recorded when the menu
loads, not again at redirect, avoiding double counting. Existing daily visitor
deduplication is preserved: the first recorded source wins. Historical records are
`unknown`. Source labels are informational and can be edited by a visitor; they are
not proof of a physical tap. Analytics includes a UTC date filter for source counts.

Sign codes use 60 cryptographically random bits from UUID random bytes, with unique
constraints and bounded collision retries. Database RPCs enforce tenant/role access;
anonymous clients cannot list signs. Public redirects use the existing local rate
limiter (120 requests/minute/IP). As with other local limits, deployments across
replicas need shared edge throttling and a proxy that overwrites forwarded IP headers.

Run `npm run test:nfc`, `npm run test:nfc:browser`, `npm run typecheck`, `npm run lint`, and
`npm run build`. Physical writing/reading, production migrations, and live deployment
must be verified separately; local fixture tests do not establish these.

Local verification for this change: all 187 Node tests passed, including the real
PostgreSQL fixture for sign lifecycle and tenant isolation. The browser fixture uses
the actual React component and QR encoder with isolated API responses. It checks
clipboard copying, downloads, setup flags, confirmation and layouts at 1440px and
390px. Screenshots and downloaded examples are under `artifacts/nfc-browser/`.
