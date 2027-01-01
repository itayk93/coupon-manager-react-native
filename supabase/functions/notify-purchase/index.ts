// One post-commit push for one explicit purchase. SQL owns the single in-app row.
import { requireUser } from '../_shared/auth.ts';
import { corsHeadersFor,jsonResponseFor } from '../_shared/cors.ts';
import { createServiceClient,sendSilentWalletSyncPush } from '../_shared/push.ts';
import { queuePush,schedulePushFlush } from '../_shared/pushBatch.ts';
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeadersFor(req)});
 if(req.method!=='POST')return jsonResponseFor(req,{error:'POST_REQUIRED'},405);
 try{
  const owner=await requireUser(req),body=await req.json(),db=createServiceClient();
  if(typeof body.purchase_id!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(body.purchase_id))return jsonResponseFor(req,{error:'INVALID_ID'},400);
  const {data:purchase,error}=await db.from('coupon_purchases').select('id,receipt,created_at').eq('id',body.purchase_id).eq('user_id',owner.id).single();
  if(error||!purchase)return jsonResponseFor(req,{error:'NOT_FOUND'},404);
  // No replay of old receipts to buzz a phone indefinitely.
  if(Date.now()-Date.parse(purchase.created_at)>86400000)return jsonResponseFor(req,{skipped:'old_purchase'});
  await sendSilentWalletSyncPush(db,owner.id);
  const {data:prefs,error:pe}=await db.from('notification_preferences').select('push,type_channels').eq('user_id',owner.id).maybeSingle();if(pe)throw pe;
  if(prefs?.push===false||prefs?.type_channels?.purchase_recorded?.push===false)return jsonResponseFor(req,{skipped:'preferences'});
  const {error:claim}=await db.from('notification_events').insert({user_id:owner.id,type:'purchase_recorded',dedupe_key:purchase.id});
  if(claim)return jsonResponseFor(req,{skipped:'claimed_or_failed'});
  const {data:subscriptions,error:se}=await db.from('push_subscriptions').select('endpoint,subscription,kind,expo_token').eq('user_id',owner.id);if(se)throw se;
  const receipt=purchase.receipt;
  // The banner is the batch, not this receipt: a purchase almost always lands
  // beside a usage notification or two, and those should buzz once together.
  const queued=await queuePush(db,{userId:owner.id,type:'purchase_recorded',title:'הרכישה עודכנה',body:`מומשו ${Number(receipt.total).toFixed(2)} ₪ באמצעות ${receipt.items.length} קופונים`,link:`/purchase/${purchase.id}`,tag:`purchase-${purchase.id}`,iconKey:'balance-updated'});
  if(!queued)return jsonResponseFor(req,{error:'NOTIFICATION_FAILED'},400);
  await schedulePushFlush(db,owner.id,subscriptions||[]);
  return jsonResponseFor(req,{data:{queued:true}});
 }catch{return jsonResponseFor(req,{error:'NOTIFICATION_FAILED'},400)}
});
