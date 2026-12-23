/** Single allowlist for API, MCP, approval UI and documentation. No table/RPC passthrough. */
export const AGENT_SCOPES = ['wallet.read','secrets.read','wallet.write','wallet.delete','usage.write','sharing.write','sales.write','preferences.write','profile.write','locations.read','account.export','account.delete','ai.invoke','notifications.write'] as const;
export type AgentScope = typeof AGENT_SCOPES[number];
type Operation = { scope: AgentScope; read?: boolean; vault?: string; rpc?: string; required?: string[]; description: string };
export const AGENT_OPERATIONS: Record<string, Operation> = {
 'wallet.list': {scope:'wallet.read',read:true,vault:'list',description:'Own active coupons with ledger_used_value and remaining_value projection. Coupon secrets require a separate scope.'},
 'wallet.get': {scope:'wallet.read',read:true,vault:'get',required:['id'],description:'One owned coupon.'},
 'wallet.deleted': {scope:'wallet.read',read:true,vault:'list_deleted',description:'Own recently deleted coupons.'},
 'wallet.create': {scope:'wallet.write',vault:'create',required:['coupon.company','coupon.code'],description:'Create a coupon after owner review.'},
 'wallet.update': {scope:'wallet.write',vault:'update',required:['id','updates'],description:'Change an owned coupon after owner review.'},
 'wallet.trash': {scope:'wallet.delete',vault:'soft_delete',required:['ids'],description:'Move owned coupons to recently deleted.'},
 'wallet.restore': {scope:'wallet.write',vault:'restore',required:['ids'],description:'Restore own coupons.'},
 'wallet.destroy': {scope:'wallet.delete',vault:'hard_delete',required:['ids'],description:'Permanently delete own coupons already in trash.'},
 'sales.list': {scope:'wallet.read',read:true,vault:'list_sales',description:'Own sales.'},
 'sales.record': {scope:'sales.write',vault:'record_manual_sale',required:['couponId','sale'],description:'Record sale using the existing domain validation.'},
 'sharing.received': {scope:'wallet.read',read:true,vault:'shared_with_me',description:'Shares received by this account. Codes, descriptions and the sender address stay in the app.'},
 'sharing.sent': {scope:'wallet.read',read:true,vault:'my_shares',description:'Shares sent by this account.'},
 'sharing.create': {scope:'sharing.write',vault:'create_share',required:['couponId','recipientEmail','shareType'],description:'Share an owned coupon with an explicitly selected recipient.'},
 'sharing.link': {scope:'sharing.write',vault:'create_share_link',required:['couponId','shareType'],description:'Create a one-day coupon share link. May disclose a coupon code to its recipient.'},
 'sharing.preview': {scope:'wallet.read',read:true,vault:'share_link_preview',required:['token'],description:'Inspect an existing coupon share link.'},
 'sharing.claim': {scope:'sharing.write',vault:'claim_share_link',required:['token','accept'],description:'Claim an explicit share link after review.'},
 'sharing.respond': {scope:'sharing.write',vault:'respond_to_share',required:['id','accept'],description:'Accept or decline a share.'},
 'sharing.revoke': {scope:'sharing.write',vault:'revoke_share',required:['id'],description:'Revoke an owned share.'},
 'account.export': {scope:'account.export',vault:'export_account',description:'Export full account, including coupon secrets. Available to the owner only in approval UI.'},
 'account.delete': {scope:'account.delete',vault:'delete_account',description:'Permanently erase account after explicit owner approval. Irreversible.'},
 'usage.record': {scope:'usage.write',rpc:'record_coupon_purchase',required:['purchase_id','items','place_name','place_address'],description:'Atomic purchase across owned coupons. Exact branch/address, amounts and expected balances required.'},
 'ai.parse_coupon': {scope:'ai.invoke',required:['text'],description:'Owner-approved OpenAI parsing. Requires separate current account AI consent. Provider processing may be billable.'},
 'ai.parse_usage': {scope:'ai.invoke',required:['imageBase64'],description:'Owner-approved OpenAI screenshot parsing. Requires separate current account AI consent; no usage saved automatically.'},
 'tags.list': {scope:'wallet.read',read:true,required:['couponId'],description:'Tags attached to an owned coupon.'},
 'tags.set': {scope:'wallet.write',required:['couponId','names'],description:'Replace tags on an owned coupon using existing transactional RPC.'},
 'usage.delete': {scope:'usage.write',required:['couponId','source','recordId'],description:'Delete an owned coupon ledger record and recalculate through the domain RPC.'},
 'usage.history': {scope:'wallet.read',read:true,required:['couponId'],description:'Owned coupon usage and transaction history, complete paginated ledger. Places are included only with locations.read.'},
 'purchases.get': {scope:'wallet.read',read:true,required:['purchase_id'],description:'Own explicit purchase receipt, all included coupons. The place is included only with locations.read.'},
 'notifications.list': {scope:'wallet.read',read:true,description:'Most recent 50 visible notifications in the owner account.'},
 'notifications.view': {scope:'notifications.write',required:['id'],description:'Mark one owned notification viewed.'},
 'notifications.hide': {scope:'notifications.write',required:['id'],description:'Hide one owned notification without deleting history.'},
 'notifications.view_all': {scope:'notifications.write',description:'Mark all currently visible owned notifications viewed.'},
 'referral.get': {scope:'wallet.read',read:true,description:'Own invitation code only, no referral reward/admin data.'},
 'profile.avatar': {scope:'profile.write',required:['avatar'],description:'Select one of the twenty built-in avatars. No arbitrary image URL or upload.'},
 'profile.get': {scope:'wallet.read',read:true,description:'Own basic profile.'},
 'profile.update': {scope:'profile.write',required:['updates'],description:'Change basic profile name and description only.'},
 'preferences.get': {scope:'wallet.read',read:true,description:'Own notification preferences.'},
 'preferences.update': {scope:'preferences.write',required:['updates'],description:'Set notification channels, per-kind choices, expiry windows and timezone. Does not grant AI or marketing consent.'},
 'locations.lookup': {scope:'locations.read',required:['query'],description:'Owner-approved Google Places lookup, up to five explicit branch/address choices. May incur provider cost. Select and confirm a choice before recording usage; never auto-select the first.'},
 'locations.search': {scope:'locations.read',read:true,required:['query'],description:'Search saved coupon-use places. Returns explicit options, not an inferred branch.'},
};
export const SECRET_FIELDS = new Set(['code','description','cvv','card_exp','buyme_coupon_url','strauss_coupon_url','xgiftcard_coupon_url','xtra_coupon_url','share_token','recipient_email','share_link','url','details','message','description_snapshot','coupon_code_snapshot','buyer_email','buyer_phone','buyer_name']);
export function redactAgentResult(value: unknown, allowSecrets: boolean): unknown {
 if (Array.isArray(value)) return value.map(v=>redactAgentResult(v,allowSecrets));
 if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).filter(([key])=>allowSecrets||!SECRET_FIELDS.has(key)).map(([key,v])=>[key,redactAgentResult(!allowSecrets&&(key==='shared_with'||key==='shared_by')&&v&&typeof v==='object'?{...v,email:undefined}:v,allowSecrets)]));
 return value;
}
const PLACE_FIELDS=new Set(['place_name','place_address','place_id','latitude','longitude','location']);
/** Where a purchase was made is its own permission, whichever operation returns it. */
export function withoutPlaces(value:unknown):unknown{
 if(Array.isArray(value))return value.map(withoutPlaces);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!PLACE_FIELDS.has(key)).map(([key,v])=>[key,withoutPlaces(v)]));
 return value;
}
export function missingAgentFields(operation:string,input:Record<string,unknown>):string[] {
 const spec=AGENT_OPERATIONS[operation]; if(!spec) throw Error('UNKNOWN_OPERATION');
 const missing=(spec.required||[]).filter(path=>{const v=path.split('.').reduce<any>((x,k)=>x?.[k],input);return v===undefined||v===null||v===''||(Array.isArray(v)&&!v.length&&!(operation==='tags.set'&&path==='names'))});
 if(operation==='usage.record'&&Array.isArray(input.items)) input.items.forEach((item:any,i:number)=>{
  for(const key of ['coupon_id','amount','expected_used']) if(item?.[key]===undefined||item?.[key]===null)missing.push(`items.${i}.${key}`);
 });
 return missing;
}
export function validateAgentScopes(scopes:unknown): AgentScope[] {
 if(!Array.isArray(scopes)||!scopes.length||scopes.some(s=>!AGENT_SCOPES.includes(s))) throw Error('INVALID_SCOPES');
 if(scopes.includes('secrets.read')&&!scopes.includes('wallet.read'))throw Error('WALLET_READ_REQUIRED');
 return [...new Set(scopes)] as AgentScope[];
}
