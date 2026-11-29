# Coupon Master per-user agent interface

## Release status

Backend migrations and 15 functions were deployed on 2026-11-29. Live isolated-account acceptance verified OAuth registration, owner consent, S256 exchange and code replay rejection; scoped wallet redaction, different-owner rejection, immutable purchase approval, replay prevention, full receipt, revocation and owner export/delete. Temporary accounts were removed. Web discovery release and independent consumer-client connection acceptance still need verification. Native notification/widget changes need a new native build and installed-device acceptance.

## Account and authorization boundary

The same MCP/REST endpoint is used by every account. A connection resolves to exactly one existing application user. No client-supplied user ID or arbitrary table/RPC passthrough is accepted. The legacy admin Instinct API remains separate.

The account screen can issue a scoped bearer key, displayed once, with 7/30/90-day expiry and explicit consent. Only its SHA-256 hash is stored. Treat the key as a secret, not text to paste into a conversation.

OAuth supports public clients with dynamic registration, exact registered HTTPS/native-loopback redirects, S256 PKCE, a resource-bound authorization code and a one-hour opaque access token. An authorization request needs owner sign-in and explicit scope selection. Authorization codes last two minutes and can be exchanged once. No refresh token, implicit grant or client-credentials grant is implemented. Reconnect after expiry. Client names from dynamic registration are unverified labels; the consent screen displays the callback hostname and full URI.

Discovery issuer is the canonical web origin. Vercel rewrites its well-known documents to the function metadata endpoints. The MCP endpoint challenges unauthenticated requests with a resource-metadata pointer. Migrations and functions must exist before those web rewrites are deployed.

## Request protocol

REST POST body:

```json
{"mode":"catalog"}
```

```json
{"mode":"read","operation":"wallet.list","input":{}}
```

A write is always a proposal, never direct execution:

```json
{
  "mode":"prepare",
  "operation":"usage.record",
  "idempotency_key":"a-unique-intent-key",
  "input":{
    "purchase_id":"00000000-0000-4000-8000-000000000001",
    "place_name":"Owner-confirmed business and branch",
    "place_address":"Owner-confirmed full address",
    "items":[{"coupon_id":1,"amount":20,"expected_used":0}]
  }
}
```

The owner reviews the immutable proposal in Account > Agent connections. Repeated preparation with the same key and changed input is rejected. Approval requires the current authenticated owner, current scopes, an unexpired unrevoked connection, and a one-use action claim. The agent cannot approve itself. An uncertain action is marked indeterminate, never automatically repeated.

Missing fields return `needs_input`, field-specific questions and an unsaved continuation. Do not invent amounts, recipients, branches or addresses. `locations.search` returns historical saved options. `locations.lookup` is an owner-approved Google Places lookup returning up to five choices, not an automatic branch selection. Provider lookup may have a cost. AI parsing requires an explicit action, its scope, coupon-secret permission and current separate OpenAI consent. Parsing does not save a coupon or usage automatically.

Poll `{"mode":"status","action_id":"..."}` for the receipt. Account exports are returned only to the owner screen, never to agent polling. Coupon secrets and free-text sensitive fields are redacted without `secrets.read`. The live catalog is authoritative for supported operations and scopes.

MCP uses stateless JSON-RPC POST, initialize/ping/tools/list/tools/call, with one `coupon_master` tool carrying the same mode/operation/input fields. GET streaming is not implemented. This is not a guarantee of compatibility with every MCP client.

## Explicit multi-coupon purchase

A purchase has an explicit UUID, one branch/address and one or more owned coupon amounts. It is not inferred from nearby timestamps. The database locks coupon IDs in stable order, checks ownership/status/expected ledger-backed balance and overspend, then atomically writes all ledger entries, balances and the complete receipt. Replaying the exact UUID/payload returns the original receipt. Changed payloads under that UUID fail.

One durable in-app notification links all purchase items. Push is a separate best-effort at-most-one attempt subject to preferences; lack of push never means the purchase should be repeated. The app keeps a pending frozen intent on the device after an uncertain response. Clearing that intent does not undo a purchase and needs an explicit warning.

## Retention and deletion

- Bearer access tokens are stored as hashes.
- Action payloads and receipts are encrypted. Actions expire after 24 hours and are purged daily after an additional day.
- Agent audit rows omit request bodies and are purged after 90 days.
- OAuth pending requests expire after ten minutes, approved codes after two minutes; expired request rows are purged daily.
- OAuth client registrations are removed after 90 days. No third-party metadata fetch or arbitrary URL retrieval is performed by registration.
- Per-account connections and related rows cascade when the application user is erased. Account exports include the owner's connections, action proposals/receipts, audit, OAuth request metadata and purchase receipts.
- Infrastructure backups and third-party retention are separate, as the privacy policy explains.

## Deployment order and acceptance

1. Compare current remote main and migration history. Never overwrite unrelated changes.
2. Apply the three migrations through a tracked migration route. Do not silently execute SQL without recording migration state.
3. Deploy the new functions and all changed shared dependants, preserving each function's JWT verification setting. Scoped agent and OAuth endpoints do their own authentication; owner management and purchase notification require owner JWTs.
4. Deploy web code and well-known rewrites only after backend readiness.
5. Verify real account isolation, OAuth code/PKCE/resource failure paths, explicit owner approval, revocation, idempotent purchase retries, account export/delete, push preference/delivery and complete receipt links.
6. Verify a native build on an installed device for background notifications and widget behavior. OS-controlled background delivery/redraw is best effort, never an immediate-refresh guarantee.

## Explicit exclusions pending further work

Admin-only scraping, admin management, financial rewards/payment administration, sign-in credentials and device permission prompts. Legal acceptance, AI consent and marketing choices are not exposed for an agent to bypass. The current catalog covers primary wallet, sharing, sales, usage/purchase, tags, profile, notification-preference, account export/delete, AI parsing and location-choice operations. It does not yet cover every possible application action, profile-image upload, every tutorial state, or provider-admin refresh. Do not advertise universal all-actions coverage.
