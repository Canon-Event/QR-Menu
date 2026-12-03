# Plan services and restaurant access

Apply `supabase/phase-service-access.sql` in the Supabase SQL Editor **after** the base schema, rate limiting, subscriptions, platform administration and every installed optional module. Deploy the application after this migration succeeds. It is repeatable and preserves existing restaurant data. Reapply it last if a later module migration replaces its functions or policies.

The application fails closed with `503` when it cannot verify service access. Installing only the frontend does not activate access controls. The SQL has been tested locally against isolated PostgreSQL; it has not been applied to the live Supabase project by this change.

## Use the controls

In **Super admin → Plans & pricing**, Free, Standard and Premium appear first as compact cards with pricing, service counts and restaurant counts. Click **Manage services** on a plan to open its service editor directly. Check the services to include, enter a reason, review the immediate effect and save. The editor can switch between plans and warns before closing with unsaved changes. Closing restores focus to the opening card. The displayed restaurant count indicates which current users inherit the plan. Changes affect existing and future restaurants using that plan. Pricing versions and renewal dates are separate.

In **Restaurants → View restaurant → Restaurant service access**, each service can inherit the plan, grant an exception or block access. Choose **Use plan default** to remove an override. Turn off **Service access active** to suspend all configured services and the public menu; turn it back on to restore the stored defaults/overrides. An explicit restaurant override survives subsequent plan changes. Suspension takes priority over every grant.

Controls cover digital menus, photos, videos, 3D models, menu customization, CSV tools, menu photo import, ordering, billing/POS, guest phone verification, inventory, loyalty, employee management, staff workspace, analytics and notifications. A toggle grants access to an installed capability; it does not install a module, create content or provision a third-party service.

The digital menu is required for media, menu tools and ordering. Guest phone verification also requires ordering. Revoking verification does not bypass an existing mandatory phone-approval rule: turn off that rule before revoking the service if guests should continue ordering without verification.

## Enforcement and defaults

Server pages and APIs check current entitlements. Restrictive database policies protect direct owner/staff table access; protected database entry points check entitlements before security-definer operations. Media updates and customization changes also have database triggers, and storage policies block disallowed uploads and private employee-photo access. Staff membership permissions still apply in addition to plan access. A grant cannot turn a waiter into a manager.

Current paid periods determine managed plan access on each check, even if the expiry worker is delayed. Restaurants without a managed subscription retain their legacy tier. Plan configuration starts with previously accessible operational modules enabled, preserving existing installations. Media follows the earlier defaults: photos/videos for Standard and Premium, 3D for Premium. Review and save your desired commercial inclusions before launch; this migration deliberately does not silently remove operational modules from existing Free restaurants.

The public pricing cards, comparison and plan dialog use the same plan definitions. Restaurant-specific exceptions remain private. If the service list is unavailable, the pricing page states that instead of advertising stale features.

## Billing, stored data and active sessions

Service changes do not charge, refund or cancel subscriptions. Use the separate next-renewal plan action for billing changes. Login and subscription status, cancellation and payment verification remain available. Existing signed restaurant payment callbacks and subscription payments can still settle after access is removed; creating a new restaurant payment is blocked when billing access is denied.

Revocation blocks subsequent protected requests and page loads. It cannot erase information already downloaded into an open browser. Data is retained for restoration. Public dish-media files are hidden from fresh menu renders and disallowed changes/uploads are blocked; already-shared public file URLs and external caches are not deleted or invalidated by an entitlement change.

All updates require a verified allowlisted administrator and an action reason. Shared persistent admin rate limits apply. Revision checks reject stale saves with `409`; refresh and review instead of overwriting another administrator's change. The audit trail records the actor, reason and before/after configuration.

## Verify

```powershell
pnpm test:services
pnpm test:admin
pnpm test:admin:browser
pnpm typecheck
pnpm build
```

These tests use synthetic records in isolated PostgreSQL and local provider fixtures; no live restaurants, messages or charges are changed.
