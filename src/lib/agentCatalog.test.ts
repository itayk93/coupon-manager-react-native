import {describe,it,expect} from 'vitest';
import {AGENT_OPERATIONS,AGENT_SCOPES,missingAgentFields,redactAgentResult,validateAgentScopes} from '../../supabase/functions/_shared/agentCatalog';
import fs from 'node:fs';
const read=(p:string)=>fs.readFileSync(p,'utf8');
describe('agent own-account boundary',()=>{
 it('catalog is explicit, scoped and has no table or RPC passthrough',()=>{
  expect(Object.keys(AGENT_OPERATIONS).length).toBeGreaterThan(20);
  for(const op of Object.values(AGENT_OPERATIONS))expect(AGENT_SCOPES).toContain(op.scope);
  expect(AGENT_OPERATIONS['rpc']).toBeUndefined();expect(AGENT_OPERATIONS['query']).toBeUndefined();
 });
 it('requires secret scope to include wallet read, rejects unknown scopes',()=>{
  expect(()=>validateAgentScopes(['secrets.read'])).toThrow();expect(()=>validateAgentScopes(['admin'])).toThrow();
  expect(validateAgentScopes(['wallet.read','wallet.read'])).toEqual(['wallet.read']);
 });
 it('returns missing details without inventing amounts or address',()=>{
  expect(missingAgentFields('usage.record',{purchase_id:'a',items:[{coupon_id:1,amount:20}]})).toEqual(['place_name','place_address','items.0.expected_used']);
  expect(missingAgentFields('wallet.create',{coupon:{company:'X'}})).toEqual(['coupon.code']);
  expect(missingAgentFields('sharing.respond',{id:4,accept:false})).toEqual([]);
 });
 it('recursively removes secret fields including nested share responses',()=>{
  expect(redactAgentResult([{code:'secret',description:'secret',company:'A',coupon:{cvv:'100',value:50,share_token:'t'}}],false)).toEqual([{company:'A',coupon:{value:50}}]);
  expect(redactAgentResult({code:'secret'},true)).toEqual({code:'secret'});
 });
 it('limits injected read actor to the explicit read list, owner coupon only',()=>{
  const s=read('supabase/functions/_shared/couponVaultHandler.ts');
  expect(s).toContain("if (readActor && !['list','get','list_deleted','list_sales','shared_with_me','my_shares','share_link_preview'].includes(body.action))");
  expect(s).toContain("if (readActor && data.user_id !== user.id) throw new Error('NOT_FOUND')");
 });
 it('agent token cannot commit or approve, stored proposals are encrypted',()=>{
  const s=read('supabase/functions/agent-api/index.ts');expect(s).not.toContain("claim_agent_action");expect(s).not.toContain("owner,true");
  expect(s).toContain("payload_encrypted:await encryptCouponValue(canonical)");expect(s).toContain("body.mode!=='prepare'||op.read");
  expect(s).toContain("IDEMPOTENCY_CONFLICT_USE_NEW_KEY_FOR_EDITS");
 });
 it('owner approves only frozen payload after current scope and revocation recheck',()=>{
  const s=read('supabase/functions/manage-agent-connections/index.ts');expect(s).toContain('await requireUser(req)');
  expect(s).toContain("confirmed!==true");expect(s).toContain("claim_agent_action");
  expect(s).toContain('executeAgentOperation(req,proposal.operation,proposal.input,owner,true)');
  expect(s).toContain("state:'indeterminate'");
 });
 it('purchase is one transaction with stable locks, balance check and explicit ID replay',()=>{
  const s=read('supabase/migrations/20261129104500_coupon_purchase.sql');
  for(const part of ['pg_advisory_xact_lock','order by c.id for update','BALANCE_CHANGED_REVIEW_AGAIN','IDEMPOTENCY_CONFLICT','DUPLICATE_COUPON','INSUFFICIENT_COUPON_BALANCE',"'/purchase/'||p_purchase_id"] )expect(s).toContain(part);
  expect(s.match(/insert into public.notifications/g)).toHaveLength(1);
 });
});
