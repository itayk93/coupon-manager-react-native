import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notifyEvent } from './notifyEvent';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: {} } }) },
    functions: { invoke },
  },
}));

const payload = { couponId: 2, importKey: 'manual-123', fullyUsed: false };
beforeEach(() => invoke.mockReset().mockResolvedValue({ error: null }));

describe('client rollout compatibility', () => {
  it.each([[false, 'wallet_changed'], [true, 'coupon_finished']] as const)('uses %s legacy route only if the server rejects the new event', async (fullyUsed, legacy) => {
    invoke.mockResolvedValueOnce({ error: { context: Response.json({ error: 'unknown event' }, { status: 400 }) } });
    notifyEvent('usage_recorded', { ...payload, fullyUsed });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(invoke).toHaveBeenNthCalledWith(2, 'notify-event', { body: { event: legacy, couponId: 2 } });
  });

  it.each([500, 403, 400])('does not fall back on unrelated HTTP %s errors', async (status) => {
    invoke.mockResolvedValueOnce({ error: { context: Response.json({ error: 'other failure' }, { status }) } });
    notifyEvent('usage_recorded', payload);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(invoke).toHaveBeenCalledExactlyOnceWith('notify-event', { body: { event: 'usage_recorded', ...payload } });
  });
});
