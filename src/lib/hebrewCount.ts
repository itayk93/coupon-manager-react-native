/** `1` → "קופון אחד", otherwise "N קופונים". */
export function formatCouponCount(count: number): string {
  return count === 1 ? "קופון אחד" : `${count} קופונים`;
}

/** `1` → "קופון אחד פג", otherwise "N קופונים פגו" (verb agrees with the count). */
export function formatExpiredCouponCount(count: number): string {
  return count === 1 ? "קופון אחד פג" : `${count} קופונים פגו`;
}
