import {projectAgentWallet} from './agentWalletProjection.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { handleCouponVault } from './couponVaultHandler.ts';
import { AGENT_OPERATIONS } from './agentCatalog.ts';
import { requireUser } from './auth.ts';
import { sendSilentWalletSyncPush } from './push.ts';
export const agentDb=()=>createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
export async function executeAgentOperation(req:Request,operation:string,input:Record<string,unknown>,owner:Awaited<ReturnType<typeof requireUser>>,ownerApproval=false){
 const spec=AGENT_OPERATIONS[operation];if(!spec)throw Error('UNKNOWN_OPERATION');if(!spec.read&&!ownerApproval)throw Error('OWNER_APPROVAL_REQUIRED');
 if(spec.vault){
  const response=await handleCouponVault(new Request(req.url,{method:'POST',headers:req.headers,body:JSON.stringify({...input,action:spec.vault})}),ownerApproval?undefined:owner);
  const data=await response.json();if(!response.ok||data.error)throw Error(data.error||'DOMAIN_ERROR');return ['wallet.list','wallet.get','wallet.deleted'].includes(operation)?await projectAgentWallet(agentDb(),data.data):data.data;
 }
 const db=agentDb();
 if(operation.startsWith('ai.')){
  if(!owner.ai_consent)throw Error('SEPARATE_AI_CONSENT_REQUIRED');
  const caller=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')||''}},auth:{persistSession:false}});
  const functionName=operation==='ai.parse_coupon'?'parse-coupon':'parse-usage-screenshot';
  const body=operation==='ai.parse_coupon'?{text:input.text}:{imageBase64:input.imageBase64};
  const {data,error}=await caller.functions.invoke(functionName,{body});if(error||data?.error)throw Error('PROVIDER_REQUEST_FAILED');return data;
 }
 if(['tags.list','tags.set','usage.delete'].includes(operation)){
  const {data:coupon,error:e}=await db.from('coupon').select('id').eq('id',input.couponId).eq('user_id',owner.id).single();if(e||!coupon)throw Error('NOT_FOUND');
  if(operation==='tags.list'){const {data,error}=await db.from('coupon_tags').select('tag:tag_id(id,name)').eq('coupon_id',coupon.id);if(error)throw error;return data;}
  const caller=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')||''}},auth:{persistSession:false}});
  const {data,error}=operation==='tags.set'?await caller.rpc('set_coupon_tags',{p_coupon_id:coupon.id,p_names:input.names}):await caller.rpc('delete_coupon_ledger_record',{p_coupon_id:coupon.id,p_source:input.source,p_record_id:input.recordId});if(error)throw error;
  if(operation==='usage.delete')await sendSilentWalletSyncPush(db,owner.id);
  return data;
 }
 if(operation==='purchases.get'){
  const {data,error}=await db.from('coupon_purchases').select('receipt').eq('id',input.purchase_id).eq('user_id',owner.id).single();if(error)throw Error('NOT_FOUND');return data.receipt;
 }
 if(operation==='usage.history'){
  const {data:coupon,error:e}=await db.from('coupon').select('id').eq('id',input.couponId).eq('user_id',owner.id).single();if(e||!coupon)throw Error('NOT_FOUND');
  const result:Record<string,unknown[]>={coupon_usage:[],coupon_transaction:[]};
  for(const table of ['coupon_usage','coupon_transaction'])for(let from=0;;from+=1000){
   const {data,error}=await db.from(table).select('*').eq('coupon_id',coupon.id).order('id').range(from,from+999);if(error)throw error;result[table].push(...data||[]);if(!data||data.length<1000)break;
  }return result;
 }
 if(operation.startsWith('notifications.')){
  if(operation==='notifications.list'){const {data,error}=await db.from('notifications').select('id,title,message,type,link,timestamp,viewed,shown').eq('user_id',owner.id).eq('hide_from_view',false).order('timestamp',{ascending:false}).limit(50);if(error)throw error;return data;}
  let query=db.from('notifications').update(operation==='notifications.hide'?{hide_from_view:true}:{viewed:true,shown:true}).eq('user_id',owner.id);
  if(operation==='notifications.view_all')query=query.eq('hide_from_view',false);else query=query.eq('id',input.id);
  const {data,error}=await query.select('id');if(error)throw error;return{updated:(data||[]).map(n=>n.id)};
 }
 if(operation==='referral.get'){
  // Agent reads do not have an owner JWT. Query only the exact code column and owner relation, matching my_referral_status.
  const {data,error}=await db.from('referral_codes').select('code').eq('user_id',owner.id).is('revoked_at',null).maybeSingle();if(error)throw error;return data;
 }
 if(operation==='profile.avatar'){const {data,error}=await db.from('users').update({profile_image:input.avatar}).eq('id',owner.id).select('profile_image').single();if(error)throw error;return data;}
 if(operation==='profile.get') {const {data,error}=await db.from('users').select('public_id,first_name,last_name,profile_description').eq('id',owner.id).single();if(error)throw error;return data;}
 if(operation==='profile.update'){
  const updates=input.updates as Record<string,unknown>;const clean:Record<string,string>={};
  for(const [k,v]of Object.entries(updates||{})){if(!['first_name','last_name','profile_description'].includes(k)||typeof v!=='string'||v.length>1000)throw Error('INVALID_PROFILE_FIELD');clean[k]=v;}
  if(!Object.keys(clean).length)throw Error('INVALID_INPUT');
  const {data,error}=await db.from('users').update(clean).eq('id',owner.id).select('public_id,first_name,last_name,profile_description').single();if(error)throw error;return data;
 }
 if(operation==='preferences.get') {const {data,error}=await db.from('notification_preferences').select('email,push,in_app,windows,quiet_until,timezone,daily_within,type_channels').eq('user_id',owner.id).maybeSingle();if(error)throw error;return data;}
 if(operation==='preferences.update') {
  const clean:Record<string,unknown>={};for(const[k,v]of Object.entries(input.updates as Record<string,unknown>||{})){
   if(['email','push','in_app'].includes(k)){if(typeof v!=='boolean')throw Error('INVALID_PREFERENCE_FIELD');}
   else if(k==='windows'){if(!Array.isArray(v)||v.length>12||v.some(n=>typeof n!=='number'||!Number.isInteger(n)||n<0||n>365))throw Error('INVALID_PREFERENCE_FIELD');}
   else if(k==='daily_within'){if(v!==null&&(typeof v!=='number'||!Number.isInteger(v)||v<0||v>365))throw Error('INVALID_PREFERENCE_FIELD');}
   else if(k==='quiet_until'){if(v!==null&&(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(v)))throw Error('INVALID_PREFERENCE_FIELD');}
   else if(k==='timezone'){try{if(typeof v!=='string')throw Error();new Intl.DateTimeFormat('en',{timeZone:v}).format()}catch{throw Error('INVALID_PREFERENCE_FIELD')}}
   else if(k==='type_channels'){
    if(!v||typeof v!=='object'||Array.isArray(v))throw Error('INVALID_PREFERENCE_FIELD');
    for(const[type,channels]of Object.entries(v)){if(!['expiry','monthly_summary','idle_money','share_received','balance_updated','usage_recorded','coupon_finished','coupon_milestone','expired_unused','weekly_pick','unrecorded_usage','usage_detected','multipass_summary','purchase_recorded'].includes(type)||!channels||typeof channels!=='object'||Array.isArray(channels))throw Error('INVALID_PREFERENCE_FIELD');for(const[channel,enabled]of Object.entries(channels))if(!['email','push','in_app'].includes(channel)||typeof enabled!=='boolean')throw Error('INVALID_PREFERENCE_FIELD');}
   }else throw Error('INVALID_PREFERENCE_FIELD');
   clean[k]=v;
  }if(!Object.keys(clean).length)throw Error('INVALID_INPUT');
  const {data,error}=await db.from('notification_preferences').upsert({...clean,user_id:owner.id},{onConflict:'user_id'}).select('email,push,in_app,windows,quiet_until,timezone,daily_within,type_channels').single();if(error)throw error;return data;
 }
 if(operation==='locations.lookup'){
  const query=String(input.query||'').trim();if(query.length<2||query.length>200)throw Error('INVALID_QUERY');
  const key=Deno.env.get('GOOGLE_MAPS_API_KEY');if(!key)throw Error('LOCATION_PROVIDER_UNAVAILABLE');
  const response=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress,places.location'},body:JSON.stringify({textQuery:query,languageCode:'he',regionCode:'IL',maxResultCount:5})});
  if(!response.ok)throw Error('LOCATION_LOOKUP_FAILED');const data=await response.json();
  const choices=(data.places||[]).map((p:any)=>({place_id:p.id,place_name:p.displayName?.text,place_address:p.formattedAddress,latitude:p.location?.latitude,longitude:p.location?.longitude})).filter((p:any)=>p.place_id&&p.place_name&&p.place_address&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));
  return{choices,requires_selection:true,source:'Google Places',instruction:'Ask the owner which exact branch/address matches. No purchase or usage has been saved.'};
 }
 if(operation==='locations.search'){
  const query=String(input.query||'').trim();if(query.length<2||query.length>100)throw Error('INVALID_QUERY');
  const {data:coupons,error:e}=await db.from('coupon').select('id').eq('user_id',owner.id);if(e)throw e;
  if(!coupons?.length)return {choices:[],requires_selection:true};
  const {data,error}=await db.from('coupon_usage').select('place_name,place_address,latitude,longitude').in('coupon_id',coupons.map(c=>c.id)).ilike('place_name',`%${query.replace(/[%_]/g,'')}%`).order('id',{ascending:false}).limit(100);if(error)throw error;
  const seen=new Set();return {choices:(data||[]).filter(row=>{const key=JSON.stringify(row);if(seen.has(key))return false;seen.add(key);return true}),requires_selection:true};
 }
 if(operation==='usage.record'){
  const caller=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')||''}},auth:{persistSession:false}});
  const {data,error}=await caller.rpc('record_coupon_purchase',{p_purchase_id:input.purchase_id,p_items:input.items,p_place_name:input.place_name,p_place_address:input.place_address,p_timestamp:input.timestamp??null});if(error)throw error;
  // Push is best effort after the committed receipt. Never retry the purchase if delivery fails.
  try{await caller.functions.invoke('notify-purchase',{body:{purchase_id:input.purchase_id}})}catch{/* in-app receipt remains durable */}
  await sendSilentWalletSyncPush(db,owner.id);
  return data;
 }
 throw Error('UNKNOWN_OPERATION');
}
