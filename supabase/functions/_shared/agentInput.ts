// @ts-ignore Explicit extension is required by the Edge runtime.
import { AGENT_OPERATIONS } from './agentCatalog.ts';
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const text=(v:unknown,max=500)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
export function validateAgentInput(operation:string,input:Record<string,unknown>):void{
 const spec=AGENT_OPERATIONS[operation];if(!spec)throw Error('UNKNOWN_OPERATION');
 if('action'in input||'user_id'in input||'userId'in input||'auth_user_id'in input)throw Error('INVALID_IDENTITY_OVERRIDE');
 for(const key of ['id','couponId'])if(input[key]!==undefined&&!id(input[key]))throw Error('INVALID_ID');
 if(input.ids!==undefined&&(!Array.isArray(input.ids)||!input.ids.length||input.ids.length>200||input.ids.some(x=>!id(x))))throw Error('INVALID_IDS');
 if(input.purchase_id!==undefined&&(!text(input.purchase_id,36)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(String(input.purchase_id))))throw Error('INVALID_PURCHASE_ID');
 if(input.token!==undefined&&(!text(input.token,36)||!/^[0-9a-f-]{36}$/i.test(String(input.token))))throw Error('INVALID_SHARE_TOKEN');
 if(operation==='wallet.create'||operation==='wallet.update'){
  const fields=operation==='wallet.create'?input.coupon:input.updates;
  if(!record(fields)||!Object.keys(fields).length)throw Error('INVALID_COUPON');
  const strings=new Set(['company','code','description','buyme_coupon_url','strauss_coupon_url','xgiftcard_coupon_url','xtra_coupon_url','cvv','card_exp','status','expiration','date_added','purpose','source']);
  const numbers=new Set(['value','cost','used_value','widget_display_order']);const bools=new Set(['is_one_time','auto_download_details','auto_update','show_in_widget']);
  for(const[k,v]of Object.entries(fields)){
   if(strings.has(k)){if(v!==null&&(typeof v!=='string'||v.length>10000))throw Error('INVALID_COUPON_FIELD');if(k.endsWith('_coupon_url')&&v&&!/^https:\/\/[^\s/@]+\.[^\s@]+$/i.test(String(v)))throw Error('INVALID_COUPON_URL');}
   else if(numbers.has(k)){if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw Error('INVALID_AMOUNT');}
   else if(bools.has(k)){if(typeof v!=='boolean')throw Error('INVALID_COUPON_FIELD');}
   else throw Error('INVALID_COUPON_FIELD');
  }
 }
 if(operation==='usage.record'){
  if(!text(input.purchase_id,36)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(String(input.purchase_id)))throw Error('INVALID_PURCHASE_ID');
  if(!text(input.place_name,200)||!text(input.place_address,500))throw Error('INVALID_PLACE');
  if(!Array.isArray(input.items)||input.items.length<1||input.items.length>50)throw Error('INVALID_PURCHASE_ITEMS');
  const ids=new Set();for(const row of input.items){
   if(!record(row)||!id(row.coupon_id)||ids.has(row.coupon_id))throw Error('INVALID_PURCHASE_COUPON');ids.add(row.coupon_id);
   if(typeof row.amount!=='number'||!Number.isFinite(row.amount)||row.amount<=0||typeof row.expected_used!=='number'||!Number.isFinite(row.expected_used)||row.expected_used<0)throw Error('INVALID_AMOUNT');
   if(Object.keys(row).some(k=>!['coupon_id','amount','expected_used'].includes(k)))throw Error('INVALID_PURCHASE_FIELD');
  }
  if(input.timestamp!==undefined&&(!text(input.timestamp,40)||!Number.isFinite(Date.parse(String(input.timestamp)))))throw Error('INVALID_TIMESTAMP');
 }
 if(['locations.search','locations.lookup'].includes(operation)&&!text(input.query,200))throw Error('INVALID_QUERY');
 if(operation==='ai.parse_coupon'&&!text(input.text,20000))throw Error('INVALID_AI_TEXT');
 if(operation==='ai.parse_usage'&&(!text(input.imageBase64,50000)||!/^[A-Za-z0-9+/=]+$/.test(String(input.imageBase64))))throw Error('INVALID_AI_IMAGE');
 if(operation==='profile.avatar'&&(typeof input.avatar!=='string'||!/^avatar:([1-9]|1[0-9]|20)$/.test(input.avatar)))throw Error('INVALID_AVATAR');
 if(operation==='tags.set'&&(!Array.isArray(input.names)||input.names.length>50||input.names.some(n=>!text(n,100))))throw Error('INVALID_TAGS');
 if(operation==='usage.delete'&&(!['coupon_usage','coupon_transaction','sum_row'].includes(String(input.source))||!id(input.recordId)))throw Error('INVALID_LEDGER_RECORD');
 if(operation==='sharing.create'&&(!text(input.recipientEmail,254)||!/^\S+@\S+\.\S+$/.test(String(input.recipientEmail))))throw Error('INVALID_RECIPIENT');
 if(['sharing.create','sharing.link'].includes(operation)&&!['transfer','shared'].includes(String(input.shareType)))throw Error('INVALID_SHARE_TYPE');
 if(['sharing.respond','sharing.claim'].includes(operation)&&typeof input.accept!=='boolean')throw Error('INVALID_SHARE_RESPONSE');
 if(operation==='sales.record'&&(!record(input.sale)||typeof input.sale.salePrice!=='number'||!Number.isFinite(input.sale.salePrice)||input.sale.salePrice<0))throw Error('INVALID_SALE');
}
