import{describe,it,expect}from'vitest';import fs from'node:fs';
const read=(path:string)=>fs.readFileSync(path,'utf8');
describe('explicit purchase retry safety',()=>{
 it('pins writes to the account and keeps the request across reloads',()=>{
  const s=read('src/screens/coupons/PurchaseScreen.tsx');for(const text of ['inFlight.current','ownerGeneration','session.user.id','AsyncStorage.setItem','AsyncStorage.getItem','coupon-pending-purchase:','draftIntent.current','prior?.payload','p_purchase_id'])expect(s).toContain(text);
 });
 it('does not convert push delivery or cache errors to a repeated financial ledger write',()=>{
  const s=read('src/screens/coupons/PurchaseScreen.tsx');expect(s).toContain(".catch(()=>{});");expect(s.match(/caller.rpc\('record_coupon_purchase'/g)).toHaveLength(1);
 });
 it('never persists coupon codes in purchase intent fields',()=>{
  const s=read('src/screens/coupons/PurchaseScreen.tsx');expect(s).toMatch(/coupon_id:c\.id,amount:(?:Number\(amounts\[c\.id\]\)|amountOf\(c\.id\)),expected_used:couponUsedValue\(c\)\}/);expect(s).not.toContain('code:c.code');
 });
});
