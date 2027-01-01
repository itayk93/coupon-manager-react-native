import{describe,it,expect}from'vitest';import fs from'node:fs';
const read=(p:string)=>fs.readFileSync(p,'utf8');
describe('explicit purchase boundary',()=>{
 it('binds confirmed frozen purchase to current owner token, no fuzzy grouping',()=>{
 const s=read('src/screens/coupons/PurchaseScreen.tsx');for(const part of ['Crypto.randomUUID()','expected_used:couponUsedValue(c)','p_place_address:address.trim()','pending.current=frozen','Authorization:`Bearer ${session.access_token}`','generation.current!==ownerGeneration'])expect(s).toContain(part);
 expect(s.indexOf('pending.current=frozen')).toBeGreaterThan(s.indexOf("notify.confirm('אישור רכישה אחת'"));
 });
 it('uses one postcommit push claim for own committed purchase',()=>{
 const s=read('supabase/functions/notify-purchase/index.ts');expect(s).toContain("eq('user_id',owner.id)");expect(s).toContain("dedupe_key:purchase.id");expect(s).toContain('type_channels?.purchase_recorded?.push');expect(s.match(/queuePush\(/g)).toHaveLength(1);expect(s.match(/schedulePushFlush\(/g)).toHaveLength(1);
 });
 it('keeps complete detail route and both platform claims',()=>{
 expect(read('app/purchase/[id].tsx')).toContain('data.items.map');expect(read('app/purchase/[id].tsx')).toContain('`/coupons/${item.coupon_id}`');
 expect(read('public/.well-known/apple-app-site-association')).toContain('/purchase/*');expect(read('app.json')).toContain('"pathPrefix": "/purchase"');
 });
});
