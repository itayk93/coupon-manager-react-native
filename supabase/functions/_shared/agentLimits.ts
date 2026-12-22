/**
 * Emergency stop for every outside agent, without a deployment:
 *   supabase secrets set AGENT_ACCESS_DISABLED=true
 */
export const agentAccessDisabled = (): boolean =>
  (globalThis as any).Deno?.env.get('AGENT_ACCESS_DISABLED') === 'true';

export const AGENT_PAGE_SIZE = 200;

/** Lists are cut to a page, and say so, instead of filling the agent's context. */
export function pageAgentResult(data: unknown, limit: unknown, offset: unknown): Record<string, unknown> {
  const size = Number.isSafeInteger(limit) && (limit as number) > 0 ? Math.min(limit as number, AGENT_PAGE_SIZE) : AGENT_PAGE_SIZE;
  const from = Number.isSafeInteger(offset) && (offset as number) > 0 ? offset as number : 0;
  const lists = Array.isArray(data) ? { data } : data as Record<string, unknown> | null;
  const total = Math.max(0, ...Object.values(lists && typeof lists === 'object' ? lists : {}).map((v) => Array.isArray(v) ? v.length : 0));
  if (from === 0 && total <= size) return { data };
  const cut = (v: unknown) => Array.isArray(v) ? v.slice(from, from + size) : v;
  return {
    data: Array.isArray(data) ? cut(data) : Object.fromEntries(Object.entries(data as object).map(([k, v]) => [k, cut(v)])),
    page: { offset: from, limit: size, total, next_offset: from + size < total ? from + size : null },
  };
}
