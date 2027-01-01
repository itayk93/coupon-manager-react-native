import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const stub = vi.hoisted(() => ({
  coupon: {} as Record<string, unknown>,
  receipt: null as Record<string, unknown> | null,
  prefs: {} as Record<string, unknown>,
  caller: vi.fn(),
  push: vi.fn(async () => ({ sent: 1 })),
  sync: vi.fn(),
  record: vi.fn(),
  fields: [] as Array<[string, string, unknown]>,
  ledger: new Set<string>(),
  queue: [] as Array<Record<string, unknown>>,
  updated: [] as Array<[string, Record<string, unknown>]>,
}));

vi.mock('../functions/_shared/auth.ts', () => ({ requireUser: stub.caller }));
vi.mock('../functions/_shared/notificationVoice.ts', async () => {
  const { copyFor } = await import('../functions/_shared/notificationTypes.ts');
  return { phrase: copyFor };
});
vi.mock('../functions/_shared/push.ts', () => ({
  sendPushToRows: stub.push,
  sendSilentWalletSyncPush: stub.sync,
  iconFields: () => ({}),
  createServiceClient: () => ({
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let head = false;
      const builder = {
        select: (_columns?: string, options?: { head?: boolean }) => {
          head = Boolean(options?.head);
          return builder;
        },
        gt: () => builder,
        is: () => builder,
        not: () => builder,
        in: () => builder,
        eq: (field: string, value: unknown) => {
          stub.fields.push([table, field, value]);
          filters[field] = value;
          return builder;
        },
        update: (value: Record<string, unknown>) => {
          stub.updated.push([table, value]);
          return builder;
        },
        delete: () => builder,
        maybeSingle: async () => ({ data: ({
          coupon: stub.coupon,
          coupon_usage_imports: stub.receipt?.user_id === filters.user_id &&
            stub.receipt?.coupon_id === filters.coupon_id && stub.receipt?.import_key === filters.import_key
            ? stub.receipt : null,
          users: { id: 7, email: null },
          notification_preferences: stub.prefs,
        })[table as 'coupon'] }),
        then: (resolve: (x: unknown) => void) => resolve({
          data: table === 'push_subscriptions'
            ? [{ endpoint: 'mock-device' }]
            : table === 'notification_push_queue' ? stub.queue : [],
          count: head ? 0 : undefined,
          error: null,
        }),
        insert: async (value: Record<string, unknown>) => {
          if (table === 'notification_events') {
            const key = JSON.stringify(value);
            if (stub.ledger.has(key)) return { error: { code: '23505' } };
            stub.ledger.add(key);
          } else if (table === 'notifications') stub.record(value);
          else if (table === 'notification_push_queue') {
            stub.queue.push({ id: stub.queue.length + 1, ...value });
          }
          return { error: null };
        },
      };
      return builder;
    },
  }),
}));

let handler: (req: Request) => Promise<Response>;
const send = (fields = {}, method = 'POST') => handler(new Request('https://example.test/', {
  method, ...(method === 'POST' ? { body: JSON.stringify({ event: 'usage_recorded', couponId: 2, importKey: 'manual-test-1', fullyUsed: false, ...fields }) } : {}),
}));

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    // The batch window is what turns two pushes into one. In a test it is zero,
    // so the flush runs inside the same call instead of eight seconds later.
    env: { get: (name: string) => (name === 'PUSH_BATCH_WINDOW_MS' ? '0' : undefined) },
    serve: (fn: typeof handler) => { handler = fn; },
  });
  await import('../functions/notify-event/index.ts');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  stub.fields.length = 0;
  stub.ledger.clear();
  stub.queue.length = 0;
  stub.updated.length = 0;
  stub.caller.mockResolvedValue({ id: 7 });
  stub.coupon = { id: 2, user_id: 7, public_id: 'cpn_example', company: 'Example', value: 100, used_value: 35.6, cost: 79 };
  stub.receipt = { id: 9, coupon_id: 2, user_id: 7, import_key: 'manual-test-1', usage_count: 1, total_amount: 15.8, created_at: new Date().toISOString() };
  stub.prefs = {};
});

describe('usage notification from a committed use', () => {
  it('sends a partial-use alert to the owner, using only server amount and coupon link', async () => {
    const response = await send({ amount: 999, userId: 8 });
    expect(await response.json()).toMatchObject({ result: { push: true, in_app: false, email: false } });
    expect(stub.fields).toContainEqual(['push_subscriptions', 'user_id', 7]);
    expect(stub.push).toHaveBeenCalledWith(expect.anything(), [{ endpoint: 'mock-device' }], expect.objectContaining({
      body: expect.stringContaining('15.80'), url: '/coupons/cpn_example', tag: 'usage-9',
    }));
    expect(stub.sync).toHaveBeenCalledWith(expect.anything(), [7]);
  });

  it('claims once across concurrent replay and a later change in coupon balance', async () => {
    await Promise.all([send(), send()]);
    stub.coupon.used_value = 100;
    expect(await (await send({ fullyUsed: true })).json()).toMatchObject({ result: { skipped: 'duplicate' } });
    expect(stub.push).toHaveBeenCalledTimes(1);
    expect(stub.record).not.toHaveBeenCalled();
    expect(stub.sync).toHaveBeenCalledTimes(1);
  });

  it('uses the finished coupon message for a full redemption, not two alerts', async () => {
    stub.coupon.used_value = 100;
    await send({ fullyUsed: true });
    expect(stub.record).toHaveBeenCalledWith(expect.objectContaining({ type: 'coupon_finished' }));
    expect(stub.push).toHaveBeenCalledTimes(1);
  });

  it.each([{ push: false }, { type_channels: { usage_recorded: { push: false } } }])('respects push preferences %j', async (preferences) => {
    stub.prefs = preferences;
    await send();
    expect(stub.push).not.toHaveBeenCalled();
  });

  it.each([
    { usage_count: 0 }, { total_amount: 0 }, { coupon_id: 555 }, { user_id: 8 },
    { created_at: '2000-01-01' }, { import_key: 'unknown-1' },
  ])('skips missing, empty or stale receipts %j', async (invalid) => {
    Object.assign(stub.receipt!, invalid);
    expect(await (await send()).json()).toMatchObject({ skipped: 'no-recent-usage' });
    expect(stub.push).not.toHaveBeenCalled();
    expect(stub.record).not.toHaveBeenCalled();
  });

  it('rejects non-owners and does not make a visible notification for wallet refreshes', async () => {
    stub.caller.mockResolvedValueOnce({ id: 8 });
    expect((await send()).status).toBe(403);
    expect((await send({ event: 'wallet_changed' })).ok).toBe(true);
    expect(stub.sync).toHaveBeenCalledTimes(1);
    expect(stub.push).not.toHaveBeenCalled();
  });
});
