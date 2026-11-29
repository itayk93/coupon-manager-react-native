# Scoped agent and explicit-purchase regression fixture

These checks use disposable local data, not production accounts. The fixture is intentionally minimal. Passing does not establish full deployed-schema compatibility, real provider/Claude behavior, native notification delivery, or widget redraw timing.

1. Create a disposable local PostgreSQL database. Never point this fixture at a database containing real data.
2. Apply `fixture.sql`, followed by:
   - `../../migrations/20261129103000_agent_connections.sql`
   - `../../migrations/20261129104500_coupon_purchase.sql`
   - `../../migrations/20261129110000_agent_oauth.sql`
3. Set `AGENT_TEST_DATABASE_URL` to that database, on localhost only.
4. Run `python3 purchase_concurrency.py`.

The script resets the fixture's purchase and notification tables. It asserts single execution under ten simultaneous retries, optimistic-balance rejection for competing purchases, and stable cross-coupon lock order. The cron stub does not execute scheduled retention work.


Mocked HTTP boundary checks, with no production database or provider calls:

```sh
deno test --no-lock --allow-env --allow-net --config supabase/tests/agent/deno.json supabase/tests/agent/oauth_http_test.ts supabase/tests/agent/api_http_test.ts
```

Network permission is needed to load the pinned/runtime imports. Requests made by the handlers are replaced by fixture responses, including database calls. These tests are not deployed E2E evidence.
