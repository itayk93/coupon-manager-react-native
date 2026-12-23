import AsyncStorage from '@react-native-async-storage/async-storage';
import React,{useEffect,useRef,useState}from'react';
import { KeyboardAvoidingView, Platform, ScrollView, Pressable, View } from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';
import{SafeAreaView}from'react-native-safe-area-context';
import{useRouter}from'expo-router';
import*as Crypto from'expo-crypto';
import{useAuth}from'@/contexts/AuthContext';
import{useAppTheme}from'@/contexts/ThemeContext';
import{useCoupons}from'@/hooks/useCoupons';
import{couponUsedValue,isCouponExpired}from'@/lib/couponTotals';
import{fonts}from'@/lib/theme';
import{supabase,SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY}from'@/integrations/supabase/client';
import{createClient}from'@supabase/supabase-js';
import{useQueryClient}from'@tanstack/react-query';
import{notify}from'@/lib/notify';
import{parsePurchaseAmount}from'@/lib/purchaseAmount';
import{formatCouponCount}from'@/lib/hebrewCount';
export function PurchaseScreen(){
 const{user}=useAuth(),{theme}=useAppTheme(),{data:coupons=[]}=useCoupons(),router=useRouter(),cache=useQueryClient();
 const[amounts,setAmounts]=useState<Record<number,string>>({}),[name,setName]=useState(''),[address,setAddress]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const inFlight=useRef(false),draftIntent=useRef<{signature:string;id:string}|null>(null);
 const pending=useRef<{owner:string;payload:any}|null>(null),generation=useRef(0);
 const amountRefs=useRef<Record<number,{focus:()=>void}>>({});
 useEffect(()=>{generation.current++;setAmounts({});setName('');setAddress('');setError('');setBusy(false);pending.current=null;draftIntent.current=null;return()=>{generation.current++}},[user?.id]);
 useEffect(()=>{let active=true;void(async()=>{const session=(await supabase.auth.getSession()).data.session;if(!session||!active)return;let saved:string|null;try{saved=await AsyncStorage.getItem('coupon-pending-purchase:'+session.user.id)}catch{if(active)setError('לא ניתן לקרוא רכישה ממתינה במכשיר. בדקו את הארנק לפני רישום נוסף.');return}if(!saved||!active)return;try{const recovered=JSON.parse(saved);if(recovered.owner!==session.user.id||!recovered.payload?.p_purchase_id)return;pending.current=recovered;setName(recovered.payload.p_place_name);setAddress(recovered.payload.p_place_address);setAmounts(Object.fromEntries(recovered.payload.p_items.map((i:any)=>[i.coupon_id,String(i.amount)])));setError('נמצאה רכישה שהשמירה שלה לא אומתה. בדקו את הארנק או נסו שוב עם אותם פרטים. ניסיון חוזר ישתמש באותו מזהה.')}catch{setError('יש רכישה מקומית שלא ניתן לקרוא. בדקו את הארנק לפני רישום חוזר.')}})();return()=>{active=false}},[user?.id]);
 const text={fontFamily:fonts.body,color:theme.text,textAlign:'right'as const,fontSize:16,lineHeight:25};
 const inputStyle={...text,borderWidth:1,borderColor:theme.border,borderRadius:12,padding:12};
  const eligible=coupons.filter(c=>!c.is_shared_with_me&&(!c.status||c.status==='פעיל')&&!isCouponExpired(c)&&Number(c.value||0)-couponUsedValue(c)>0.009);
  const parsed:Record<number,ReturnType<typeof parsePurchaseAmount>>={};for(const c of eligible)parsed[c.id]=parsePurchaseAmount(amounts[c.id]||'');
  const amountOf=(id:number)=>{const p=parsed[id];return p?.kind==='valid'?p.value:NaN};
  const selected=eligible.filter(c=>parsed[c.id].kind==='valid'),total=selected.reduce((sum,c)=>{const p=parsed[c.id];return sum+(p.kind==='valid'?p.value:0)},0);
  const firstInvalid=eligible.find(c=>parsed[c.id].kind==='invalid');
 async function commit(ownerEmail:string,ownerGeneration:number){
  if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');try{
   const{data,error:sessionError}=await supabase.auth.getSession();const session=data.session;
   if(sessionError||!session||session.user.email?.toLowerCase()!==ownerEmail.toLowerCase()||generation.current!==ownerGeneration)throw Error('החשבון השתנה. יש לפתוח שוב את הרכישה');
   const frozen=pending.current;
   if(!frozen||frozen.owner!==session.user.id)throw Error('יש לבדוק ולאשר מחדש');
   await AsyncStorage.setItem('coupon-pending-purchase:'+session.user.id,JSON.stringify(frozen));
   const caller=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{global:{headers:{Authorization:`Bearer ${session.access_token}`}},auth:{persistSession:false,autoRefreshToken:false}});
   const{data:receipt,error}=await caller.rpc('record_coupon_purchase',frozen.payload);
   if(error)throw Error('השמירה לא אומתה. אפשר לבדוק את הארנק ולנסות שוב עם אותם פרטים ומזהה רכישה. אין ליצור רכישה חדשה לאותו מימוש.');
   // Do not turn post-commit delivery/cache errors into an invitation to repeat a purchase.
   const receiptId=receipt.purchase_id;
   void supabase.functions.invoke('notify-purchase',{body:{purchase_id:receiptId},headers:{Authorization:`Bearer ${session.access_token}`}}).catch(()=>{});
   await cache.invalidateQueries({queryKey:['coupons',user?.id]}).catch(()=>{});
   await AsyncStorage.removeItem('coupon-pending-purchase:'+session.user.id).catch(()=>{});
   if(generation.current!==ownerGeneration)return;
   pending.current=null;draftIntent.current=null;router.replace(`/purchase/${receiptId}`as any);
  }catch(e:any){if(generation.current===ownerGeneration)setError(e.message)}finally{inFlight.current=false;if(generation.current===ownerGeneration)setBusy(false)}
 }
 async function prepare(){
  if(!user?.email||busy||inFlight.current)return;
  if(firstInvalid){setError(`הסכום של ${firstInvalid.company} לא תקין. הזינו מספר חיובי עם עד שתי ספרות אחרי הנקודה.`);amountRefs.current[firstInvalid.id]?.focus();return}
  if(!name.trim()||!address.trim()||!selected.length){setError('בחרו קופונים והשלימו בית עסק וכתובת מלאה. לא ננחש סניף.');return}
   const items=selected.map(c=>({coupon_id:c.id,amount:amountOf(c.id),expected_used:couponUsedValue(c)}));
  if(!pending.current&&items.some(i=>!Number.isFinite(i.amount)||i.amount<=0||i.amount>Number(coupons.find(c=>c.id===i.coupon_id)?.value||0)-i.expected_used+0.001)){setError('סכום לא תקין או גדול מהיתרה. בדקו את הקופונים.');return}
  const {data}=await supabase.auth.getSession();if(!data.session||data.session.user.email?.toLowerCase()!==user.email.toLowerCase()){setError('החשבון השתנה');return}
  const signature=JSON.stringify({items:items.map(({coupon_id,amount})=>({coupon_id,amount})),name:name.trim(),address:address.trim()});
  const prior=pending.current;
  if(prior&&JSON.stringify({items:prior.payload.p_items.map(({coupon_id,amount}:any)=>({coupon_id,amount})),name:prior.payload.p_place_name,address:prior.payload.p_place_address})!==signature){setError('יש בקשת שמירה שטרם אומתה. בדקו את הארנק לפני שינוי או יצירת רכישה חדשה.');return}
  if(!draftIntent.current||draftIntent.current.signature!==signature)draftIntent.current={signature,id:Crypto.randomUUID()};
  const payload=prior?.payload||{p_purchase_id:draftIntent.current.id,p_items:items,p_place_name:name.trim(),p_place_address:address.trim(),p_timestamp:null};
  const frozen={owner:data.session.user.id,payload};const ownerEmail=user.email,current=generation.current;
  notify.confirm('אישור רכישה אחת',`${name.trim()}\n${address.trim()}\n${selected.map(c=>`${c.company}: ${amountOf(c.id).toFixed(2)} ₪`).join('\n')}\nסה"כ: ${total.toFixed(2)} ₪. הרכישה תירשם פעם אחת וכל הקופונים יעודכנו יחד.`,()=>{if(generation.current!==current)return;pending.current=frozen;void commit(ownerEmail,current)},'מאשר לרשום');
 }
 return<SafeAreaView style={{flex:1,backgroundColor:theme.background}}><ScrollView contentContainerStyle={{padding:20,gap:16,maxWidth:700,width:'100%',alignSelf:'center'}}><Pressable onPress={()=>router.back()} accessibilityRole="button"><Text style={{...text,color:theme.primary}}>חזרה</Text></Pressable><Text style={{...text,fontSize:26,fontFamily:fonts.bodyBold}}>רכישה אחת, כמה קופונים</Text><Text style={text}>בחרו את הקופונים ששימשו לאותה רכישה בלבד. כל הסכומים נשמרים יחד והתראה אחת מובילה לפירוט המלא. לא מאחדים רכישות לפי זמן או שם חברה.</Text><TextInput accessibilityLabel="בית עסק וסניף" value={name} onChangeText={setName} placeholder="בית עסק וסניף" maxLength={200} editable={!busy} style={inputStyle}/><TextInput accessibilityLabel="כתובת מלאה" value={address} onChangeText={setAddress} placeholder="כתובת מלאה, עיר ורחוב" maxLength={500} editable={!busy} style={inputStyle}/>{eligible.map(c=><View key={c.id} style={{padding:14,gap:8,borderWidth:1,borderRadius:14,borderColor:theme.border}}><Text style={{...text,fontFamily:fonts.bodyBold}}>{c.company}</Text><Text style={text}>יתרה: {(Number(c.value||0)-couponUsedValue(c)).toFixed(2)} ₪ · קופון {c.id}</Text><TextInput ref={node=>{if(node)amountRefs.current[c.id]={focus:()=>node.focus()};else delete amountRefs.current[c.id]}} accessibilityLabel={`סכום מימוש ${c.company} ${c.id}`} value={amounts[c.id]||''} onChangeText={v=>setAmounts(prev=>({...prev,[c.id]:v.replace(',','.')}))} placeholder="0.00" keyboardType="decimal-pad" editable={!busy} style={inputStyle}/></View>)}{pending.current?<Pressable accessibilityRole="button"onPress={()=>notify.confirm('ניקוי טיוטת רכישה ממתינה','רק לאחר שבדקתם בארנק אם הרכישה נשמרה. ניקוי הטיוטה אינו מוחק רכישה מהחשבון, אך ניסיון חדש יקבל מזהה אחר ועלול לרשום שימוש כפול אם אותו מימוש כבר נשמר.',()=>{if(!user?.email||busy)return;void(async()=>{const session=(await supabase.auth.getSession()).data.session;if(!session||session.user.email?.toLowerCase()!==user.email.toLowerCase())return;await AsyncStorage.removeItem('coupon-pending-purchase:'+session.user.id);pending.current=null;draftIntent.current=null;setAmounts({});setError('הטיוטה נוקתה. אין לרשום שוב רכישה שכבר נשמרה.');})().catch(()=>setError('לא ניתן לנקות את הטיוטה'))},'בדקתי את הארנק, נקה טיוטה')}><Text style={{...text,color:theme.primary}}>בדקתי את הארנק, ניקוי טיוטה ממתינה</Text></Pressable>:null}{error?<Text accessibilityRole="alert" style={{...text,color:theme.danger}}>{error}</Text>:null}</ScrollView><View style={{paddingVertical:10,paddingHorizontal:20,gap:12,borderTopWidth:1,borderTopColor:theme.border,backgroundColor:theme.card,maxWidth:700,width:"100%",alignSelf:"center"}}><Text style={{...text,fontFamily:fonts.bodyBold}}>סה"כ: {total.toFixed(2)} ₪ · {formatCouponCount(selected.length)}</Text><Pressable disabled={busy} accessibilityRole="button" onPress={()=>void prepare()} style={{padding:15,borderRadius:12,backgroundColor:theme.primary,opacity:busy?0.5:1}}><Text style={{...text,color:'#fff',textAlign:'center'}}>{busy?'בודק ושומר...':'בדיקה ואישור הרכישה'}</Text></Pressable></View></SafeAreaView>
}
