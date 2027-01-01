/**
 * A pending share link's `share_token` is a bearer credential: whoever holds it
 * can claim the coupon from any account, and a transfer link hands over
 * ownership. The owner's own client may see its tokens, because it is the
 * screen that shows and revokes them.
 *
 * A delegated read actor must not. `my_shares` and `shared_with_me` both select
 * `*` from `coupon_shares`, so without this the read-only path would hand out a
 * credential that turns a read grant into a coupon someone else now owns.
 */
export function withoutShareTokens<T extends Record<string, unknown>>(rows: T[], readActor: boolean): T[] {
  if (!readActor) return rows;
  return rows.map((row) => {
    if (!row || !('share_token' in row)) return row;
    const { share_token: _token, ...rest } = row;
    return rest as T;
  });
}
