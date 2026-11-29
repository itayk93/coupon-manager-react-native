import {validateAgentInput} from '../_shared/agentInput.ts';
import { requireUser } from '../_shared/auth.ts';
import { corsHeadersFor,jsonResponseFor } from '../_shared/cors.ts';
import { agentDb,executeAgentOperation } from '../_shared/agentDomain.ts';
import { AGENT_OPERATIONS,validateAgentScopes,missingAgentFields } from '../_shared/agentCatalog.ts';
import { encryptCouponValue,decryptCouponValue } from '../_shared/encryption.ts';
const hash=async(token:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(b=>b.toString(16).padStart(2,'0')).join('');
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeadersFor(req)});
 if(req.method!=='POST')return jsonResponseFor(req,{error:'POST_REQUIRED'},405);
 try{
  const owner=await requireUser(req),db=agentDb();const raw=await req.text();if(raw.length>65536)throw Error('PAYLOAD_TOO_LARGE');const body=JSON.parse(raw);
  if(body.action==='list'){
   const {data,error}=await db.from('agent_connections').select('id,label,token_prefix,scopes,created_at,expires_at,revoked_at,last_used_at').eq('user_id',owner.id).order('created_at',{ascending:false});if(error)throw error;
   return jsonResponseFor(req,{data,operations:AGENT_OPERATIONS,endpoint:Deno.env.get('SUPABASE_URL')+'/functions/v1/agent-api'});
  }
  if(body.action==='create'){
   if(body.consent_version!=='coupon-agent-v1'||body.confirmed!==true)throw Error('EXPLICIT_CONSENT_REQUIRED');
   const label=String(body.label||'').trim();if(!label||label.length>100)throw Error('INVALID_LABEL');
   const scopes=validateAgentScopes(body.scopes),days=Number(body.days);if(![7,30,90].includes(days))throw Error('INVALID_EXPIRY');
   const token='cm_agent_'+[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
   const {data,error}=await db.from('agent_connections').insert({user_id:owner.id,label,token_hash:await hash(token),token_prefix:token.slice(0,17),scopes,expires_at:new Date(Date.now()+days*86400000).toISOString(),consent_version:'coupon-agent-v1'}).select('id,label,scopes,expires_at').single();if(error)throw error;
   await db.from('agent_audit').insert({user_id:owner.id,connection_id:data.id,operation:'connection.create',outcome:'owner_confirmed'});
   return jsonResponseFor(req,{data:{...data,token,endpoint:Deno.env.get('SUPABASE_URL')+'/functions/v1/agent-api'}},201);
  }
  if(body.action==='revoke'){
   const {data,error}=await db.from('agent_connections').update({revoked_at:new Date().toISOString()}).eq('id',body.id).eq('user_id',owner.id).select('id').single();if(error)throw error;
   await db.from('agent_actions').update({state:'rejected'}).eq('connection_id',data.id).eq('user_id',owner.id).eq('state','pending');
   return jsonResponseFor(req,{data:{revoked:true,note:'In-flight operations that already started may finish.'}});
  }
  if(body.action==='pending'){
   const {data,error}=await db.from('agent_actions').select('id,connection_id,action,state,payload_encrypted,expires_at,created_at').eq('user_id',owner.id).eq('state','pending').gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(100);if(error)throw error;
   return jsonResponseFor(req,{data:await Promise.all((data||[]).map(async row=>{const {payload_encrypted,...rest}=row;return {...rest,proposal:JSON.parse(await decryptCouponValue(payload_encrypted))}}))});
  }
  if(body.action==='reject'){
   const {data,error}=await db.from('agent_actions').update({state:'rejected'}).eq('id',body.id).eq('user_id',owner.id).eq('state','pending').select('id').single();if(error)throw error;return jsonResponseFor(req,{data});
  }
  if(body.action==='approve'){
   if(body.confirmed!==true)throw Error('EXPLICIT_APPROVAL_REQUIRED');
   const {data:preview,error:e}=await db.from('agent_actions').select('action,payload_encrypted,connection_id').eq('id',body.id).eq('user_id',owner.id).single();if(e)throw Error('NOT_FOUND');
   const proposal=JSON.parse(await decryptCouponValue(preview.payload_encrypted));const spec=AGENT_OPERATIONS[proposal.operation];if(!spec||spec.read||proposal.operation!==preview.action||missingAgentFields(proposal.operation,proposal.input).length)throw Error('INVALID_PROPOSAL');
   const {data:connection,error:ce}=await db.from('agent_connections').select('scopes').eq('id',preview.connection_id).eq('user_id',owner.id).single();if(ce||!connection.scopes.includes(spec.scope))throw Error('SCOPE_REQUIRED');
   if(['sharing.create','sharing.link','sharing.claim','sharing.respond','ai.parse_coupon','ai.parse_usage'].includes(proposal.operation)&&!connection.scopes.includes('secrets.read'))throw Error('SCOPE_REQUIRED');
   validateAgentInput(proposal.operation,proposal.input);
   // Frozen payload only. The approval request cannot substitute a new operation or parameters.
   const {data:claimed,error:claimError}=await db.rpc('claim_agent_action',{p_id:body.id,p_user:owner.id});if(claimError)throw Error('ACTION_NOT_PENDING_OR_CONNECTION_REVOKED');
   try{
    const result=await executeAgentOperation(req,proposal.operation,proposal.input,owner,true);
    if(proposal.operation!=='account.delete'){
     const {error:receiptError}=await db.from('agent_actions').update({state:'completed',completed_at:new Date().toISOString(),receipt_encrypted:await encryptCouponValue(JSON.stringify(proposal.operation==='account.export'?{exported_to_owner:true}:result??null))}).eq('id',claimed.id).eq('state','processing');
     if(receiptError)return jsonResponseFor(req,{error:'ACTION_MAY_HAVE_SUCCEEDED_DO_NOT_RETRY_CHECK_ACCOUNT'},503);
     await db.from('agent_audit').insert({user_id:owner.id,connection_id:preview.connection_id,action_id:claimed.id,operation:proposal.operation,outcome:'completed'});
    }
    return jsonResponseFor(req,{data:result});
   }catch{
    // Some domains have external effects. Never automatically repeat a failed/uncertain approval.
    await db.from('agent_actions').update({state:'indeterminate',completed_at:new Date().toISOString()}).eq('id',claimed.id).eq('state','processing');
    return jsonResponseFor(req,{error:'ACTION_UNCERTAIN_CHECK_ACCOUNT_BEFORE_NEW_PROPOSAL'},409);
   }
  }
  throw Error('INVALID_ACTION');
 }catch(e){const text=e instanceof Error?e.message:'';const safe=/^(INVALID_|EXPLICIT_|NOT_FOUND|ACTION_NOT_|SCOPE_REQUIRED|UNAUTHENTICATED|FORBIDDEN|PAYLOAD_)/.test(text)?text:'REQUEST_FAILED';return jsonResponseFor(req,{error:safe},safe==='UNAUTHENTICATED'?401:safe==='FORBIDDEN'?403:400);}
});
