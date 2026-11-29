import type {agentDb}from'./agentDomain.ts';
/** Same conservative projection as the app: never restore value from a partial ledger. */
export async function projectAgentWallet(db:ReturnType<typeof agentDb>,value:unknown):Promise<unknown>{
 const coupons=Array.isArray(value)?value:[value];
 for(const coupon of coupons){
  if(!coupon||typeof coupon!=='object'||typeof coupon.id!=='number'||typeof coupon.value!=='number')continue;
  const usage:any[]=[],transactions:any[]=[];
  for(const[table,dest]of [['coupon_usage',usage],['coupon_transaction',transactions]]as const){
   for(let from=0;;from+=1000){
    const columns=table==='coupon_usage'?'id,used_amount,details,action':'id,source,reference_number,transaction_date,usage_amount,recharge_amount,location';
    const{data,error}=await db.from(table).select(columns).eq('coupon_id',coupon.id).order('id').range(from,from+999);if(error)throw error;dest.push(...data||[]);if(!data||data.length<1000)break;
   }
  }
  const hidden=(text:unknown)=>/multipass (?:daily|ci) flow/i.test(String(text||''));
  const mirrors=[{id:1757,canonical:1762,ref:'max_ref_1762116515_0',cref:'buyme_ref_c9ddc2eb6b5afbe6',date:'2025-11-01T22:21:00',usage:376,recharge:0},{id:1758,canonical:1763,ref:'max_ref_1762116515_1',cref:'buyme_ref_610a5d4f5f730040',date:'2025-07-03T10:21:00',usage:12,recharge:0},{id:1759,canonical:1764,ref:'max_ref_1762116515_2',cref:'buyme_ref_c1652dc7432f9bd3',date:'2025-04-09T00:00:00',usage:0,recharge:400}];
  const amounts=usage.filter(row=>!hidden(row.details||row.action)).map(row=>-Math.abs(row.used_amount||0));
  for(const row of transactions){
   if(hidden(row.location||row.source))continue;
   if(coupon.id===600&&row.source==='Multipass'&&mirrors.some(m=>row.id===m.id&&row.reference_number===m.ref&&row.transaction_date===m.date&&row.usage_amount===m.usage&&row.recharge_amount===m.recharge&&transactions.some(c=>c.id===m.canonical&&c.source==='BuyMe'&&c.reference_number===m.cref&&c.transaction_date===m.date&&c.usage_amount===m.usage&&c.recharge_amount===m.recharge)))continue;
   amounts.push((row.recharge_amount||0)-(row.usage_amount||0));
  }
  const credits=amounts.reduce((s,n)=>s+Math.max(0,n),0),debits=amounts.reduce((s,n)=>s+Math.max(0,-n),0);
  coupon.ledger_used_value=Math.max(Math.min(coupon.value,Math.max(0,coupon.used_value||0)),Math.min(coupon.value,Math.max(0,credits>0?coupon.value-credits+debits:debits)));
  coupon.remaining_value=Math.max(0,coupon.value-coupon.ledger_used_value);
 }
 return value;
}
