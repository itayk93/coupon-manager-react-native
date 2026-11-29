import {describe,it,expect}from'vitest';
import{validateAgentInput}from'../../supabase/functions/_shared/agentInput';
describe('untrusted agent payload validation',()=>{
 const base={purchase_id:'00000000-0000-4000-8000-000000000001',place_name:'Branch',place_address:'Street 1',items:[{coupon_id:1,amount:20,expected_used:0}]};
 it('accepts only explicit finite amounts and purchase location',()=>{expect(()=>validateAgentInput('usage.record',base)).not.toThrow();for(const value of [NaN,Infinity,-1,'20'])expect(()=>validateAgentInput('usage.record',{...base,items:[{coupon_id:1,amount:value,expected_used:0}]})).toThrow()});
 it('rejects user impersonation and arbitrary coupon fields',()=>{expect(()=>validateAgentInput('wallet.get',{id:1,user_id:2})).toThrow();expect(()=>validateAgentInput('wallet.update',{id:1,updates:{user_id:2}})).toThrow()});
 it('rejects duplicate coupons, arrays-as-record and empty addresses',()=>{expect(()=>validateAgentInput('usage.record',{...base,items:[...base.items,...base.items]})).toThrow();expect(()=>validateAgentInput('wallet.create',{coupon:[]})).toThrow();expect(()=>validateAgentInput('usage.record',{...base,place_address:' '})).toThrow()});
 it('requires explicit share-claim accept and limits avatar choices',()=>{expect(()=>validateAgentInput('sharing.claim',{token:'00000000-0000-4000-8000-000000000001'})).toThrow('INVALID_SHARE_RESPONSE');expect(()=>validateAgentInput('sharing.claim',{token:'00000000-0000-4000-8000-000000000001',accept:false})).not.toThrow();expect(()=>validateAgentInput('profile.avatar',{avatar:'https://outside.invalid/image'})).toThrow('INVALID_AVATAR');expect(()=>validateAgentInput('profile.avatar',{avatar:'avatar:20'})).not.toThrow()});
 it('retains explicit declines and rejects ambiguous recipients',()=>{expect(()=>validateAgentInput('sharing.respond',{id:1,accept:false})).not.toThrow();expect(()=>validateAgentInput('sharing.create',{couponId:1,recipientEmail:'Naama',shareType:'shared'})).toThrow()});
});
