import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { takeLimit } from './requestLimit.ts';

/** Paid OpenAI calls per user per 24h, shared by every AI function. */
export const MAX_AI_CALLS_PER_DAY = 60;

function serviceClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
}

/**
 * Reserves one paid call and says whether the caller may make it. Reserved
 * before the provider is called, so parallel requests and requests that end in
 * "nothing found" are counted like any other. gpt_usage stays as the token log
 * and no longer decides anything.
 */
export function takeAiCall(userId: number): Promise<boolean> {
  return takeLimit(serviceClient(), `ai:user:${userId}`, MAX_AI_CALLS_PER_DAY, 24 * 60 * 60);
}

/** Records one paid call. Logging must never break the feature. */
export async function recordAiUsage(userId: number, model: string, usage?: {
  prompt_tokens?: number; completion_tokens?: number; total_tokens?: number;
}): Promise<void> {
  try {
    await serviceClient().from('gpt_usage').insert({
      user_id: userId,
      created: new Date().toISOString(),
      model,
      prompt_tokens: usage?.prompt_tokens ?? null,
      completion_tokens: usage?.completion_tokens ?? null,
      total_tokens: usage?.total_tokens ?? null,
    });
  } catch { /* ignore */ }
}
