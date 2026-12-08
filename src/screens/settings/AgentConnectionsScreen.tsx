import React,{useCallback,useEffect,useState,useRef} from 'react';
import { View, ScrollView, Pressable, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useRouter} from 'expo-router';
import {Check} from 'lucide-react-native';
import {useAuth} from '@/contexts/AuthContext';
import {useAppTheme} from '@/contexts/ThemeContext';
import {fonts} from '@/lib/theme';
import {manageAgent,AGENT_SCOPE_LABELS} from '@/lib/agentConnections';
import {AppSwitch} from '@/components/ui/AppSwitch';
import {notify} from '@/lib/notify';
import {useQueryClient} from '@tanstack/react-query';
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';
type Connection={id:string;label:string;scopes:string[];expires_at:string;revoked_at:string|null;token_prefix:string};
type Pending={id:string;connection_id:string;action:string;expires_at:string;proposal:{operation:string;input:unknown}};
export function AgentConnectionsScreen(){
 const{theme}=useAppTheme(),router=useRouter(),{user}=useAuth(),cache=useQueryClient();
 const[label,setLabel]=useState(''),[scopes,setScopes]=useState(['wallet.read']),[days,setDays]=useState(30),[consent,setConsent]=useState(false);
 const[connections,setConnections]=useState<Connection[]>([]),[pending,setPending]=useState<Pending[]>([]),[endpoint,setEndpoint]=useState(''),[token,setToken]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState('');
 const generation=useRef(0);
 const call=useCallback((body:Record<string,unknown>)=>{if(!user?.email)throw Error('נדרשת התחברות');return manageAgent(body,user.email)},[user?.email]);
 const load=useCallback(async()=>{const current=generation.current;setError('');try{const[a,b]=await Promise.all([call({action:'list'}),call({action:'pending'})]);if(current!==generation.current)return;setConnections(a.data||[]);setEndpoint(a.endpoint||'');setPending(b.data||[])}catch(e:any){if(current===generation.current)setError(e.message)}},[call]);
 useEffect(()=>{generation.current++;setToken('');setReceipt('');setConnections([]);setPending([]);setLabel('');setScopes(['wallet.read']);setConsent(false);setEndpoint('');setError('');setBusy(false);void load();return()=>{generation.current++}},[user?.id,load]);
 const text={fontFamily:fonts.body,color:theme.text,textAlign:'right' as const,fontSize:15,lineHeight:24};
 const button=(title:string,onPress:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled||busy} onPress={onPress} style={[styles.button,{backgroundColor:theme.primary,opacity:disabled||busy?0.55:1}]}><Text style={{...text,color:'#fff',fontFamily:fonts.bodyBold}}>{title}</Text></Pressable>;
 async function run(work:()=>Promise<void>){if(busy)return;const current=generation.current;setBusy(true);setError('');try{await work()}catch(e:any){if(current===generation.current)setError(e.message)}finally{if(current===generation.current)setBusy(false)}}
 async function approve(item:Pending){await run(async()=>{const current=generation.current;const result=await call({action:'approve',id:item.id,confirmed:true});if(current!==generation.current)return;setReceipt(JSON.stringify(result.data,null,2));await cache.invalidateQueries();await load()})}
 return <SafeAreaView edges={['top']} style={{flex:1,backgroundColor:theme.background}}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':'height'}><ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
 {button('חזרה לחשבון',()=>router.back())}
 <Text maxFontSizeMultiplier={1.3} style={{...text,fontSize:26,fontFamily:fonts.bodyBold}}>חיבור סוכן אישי</Text>
 <Text style={text}>בחרו כלי חיצוני שאתם סומכים עליו. הוא יוכל לקרוא רק בהרשאות שתבחרו, ולהציע פעולות בחשבון שלכם. כל שינוי ממתין לאישור נפרד שלכם כאן. זו אינה הסכמה ל-AI או לשיווק. פענוח AI דורש הרשאה ייעודית, הסכמת AI נפרדת ואישור הפעולה, ועלול לעלות כסף. אין כאן הרשאה כללית לחיובים.</Text>
 <Text style={text}>המידע שנמסר לכלי חיצוני כפוף גם לתנאיו. ביטול חיבור עוצר בקשות חדשות, אך אינו מחזיר מידע שכבר נמסר ולא עוצר פעולה שכבר החלה. קודי קופון ופרטי מימוש דורשים הרשאה נפרדת.</Text>
 <Text style={text}>החיבור תומך ב-REST וב-MCP עם מפתח Bearer. חיבור OAuth מאפשר כניסה ואישור הרשאות לכל חשבון בנפרד, עם PKCE ותוקף של שעה. לאחר הפקיעה נדרש חיבור מחדש. אין למסור לכלי את סיסמת החשבון. חיבור ללקוח חיצוני מסוים דורש תאימות מצדו.</Text>
 {error?<Text accessibilityRole="alert" style={{...text,color:theme.danger}}>{error}</Text>:null}
 {busy?<ActivityIndicator/>:null}
 <Text style={text}>המפתח נשמר כגיבוב בלבד. הצעות ותוצאות מוצפנות בצד השרת ופגות בדרך כלל לאחר 24 שעות, עם ניקוי יומי לאחר הפקיעה. יומן בקרה ללא תוכן בקשה מנוקה לאחר 90 יום. פרטי חיבור נשמרים עד מחיקת החשבון.</Text>
 <Text style={{...text,fontFamily:fonts.bodyBold}}>חיבור חדש</Text>
 <TextInput accessibilityLabel="שם החיבור" placeholder="שם הכלי או הסוכן" placeholderTextColor={theme.textSecondary} value={label} onChangeText={setLabel} maxLength={100} style={[styles.input,text,{borderColor:theme.border}]}/>
 {Object.entries(AGENT_SCOPE_LABELS).map(([scope,title])=><View key={scope} style={styles.row}><AppSwitch value={scopes.includes(scope)} onValueChange={v=>setScopes(prev=>v?[...new Set([...prev,scope,...(scope==='secrets.read'?['wallet.read']:[])])]:prev.filter(s=>s!==scope&&(scope!=='wallet.read'||s!=='secrets.read')))}/><Text style={{...text,flex:1}}>{title}</Text></View>)}
 <View style={styles.row}>{[7,30,90].map(d=><Pressable key={d} accessibilityRole="button" accessibilityState={{selected:days===d}} onPress={()=>setDays(d)} style={[styles.input,styles.dayChip,{borderColor:days===d?theme.primary:theme.border}]}><Text style={text}>{d} ימים</Text>{days===d?<Check size={14} color={theme.primary}/>:null}</Pressable>)}</View>
 <View style={styles.row}><AppSwitch value={consent} onValueChange={setConsent}/><Text style={{...text,flex:1}}>קראתי את ההסבר ואני מאשר למסור לכלי שבחרתי מידע לפי ההרשאות שסימנתי. שינויים דורשים אישור נפרד.</Text></View>
 {button('יצירת מפתח חד-פעמי להצגה',()=>void run(async()=>{const current=generation.current;const result=await call({action:'create',label,scopes,days,confirmed:true,consent_version:'coupon-agent-v1'});if(current!==generation.current)return;setToken(result.data.token);setConsent(false);await load()}),!consent||!label.trim()||!scopes.length)}
 {endpoint?<><Text style={text}>כתובת REST/MCP</Text><Text selectable style={[text,styles.code]}>{endpoint}</Text></>:null}
 {token?<View style={[styles.card,{borderColor:theme.danger}]}><Text style={text}>המפתח מוצג רק עכשיו. הצעות ותגובות נשמרות מוצפנות עד פקיעת התוקף וניקוי יומי; יומן בקרה ללא תוכן נשמר עד 90 יום. פרטי החיבור נשמרים עד מחיקת החשבון. המפתח עצמו נשמר כגיבוב בלבד. שמרו אותו בכספת של הכלי שבחרתם,לא בצ'אט. לא ניתן לשחזר אותו,אפשר לבטל וליצור חדש.</Text><Text selectable style={[text,styles.code]}>{token}</Text>{button('סיימתי לשמור,הסתר',()=>setToken(''))}</View>:null}
 <Text style={{...text,fontSize:21,fontFamily:fonts.bodyBold}}>פעולות לאישור</Text>
 {pending.length===0?<Text style={text}>אין פעולות ממתינות.</Text>:pending.map(item=><View key={item.id} style={[styles.card,{borderColor:theme.border}]}><Text style={{...text,fontFamily:fonts.bodyBold}}>{connections.find(c=>c.id===item.connection_id)?.label||'חיבור'}:{item.action}</Text><Text style={text}>תוקף:{new Date(item.expires_at).toLocaleString('he-IL')}</Text>{item.action==='usage.record'&&item.proposal.input&&typeof item.proposal.input==='object'?<View style={{gap:8}}><Text style={text}>בית עסק: {String((item.proposal.input as any).place_name||'חסר')}</Text><Text style={text}>כתובת: {String((item.proposal.input as any).place_address||'חסרה')}</Text><Text style={text}>סה"כ למימוש: {((item.proposal.input as any).items||[]).reduce((s:number,r:any)=>s+Number(r.amount||0),0).toFixed(2)} ₪</Text>{((item.proposal.input as any).items||[]).map((r:any)=><Text key={r.coupon_id} style={text}>קופון {r.coupon_id}: מימוש {Number(r.amount).toFixed(2)} ₪, נוצל קודם {Number(r.expected_used).toFixed(2)} ₪</Text>)}</View>:null}<Text style={text}>הפרטים המלאים שיבוצעו:</Text><Text selectable style={[text,styles.code]}>{JSON.stringify(item.proposal.input,null,2)}</Text><Text style={text}>בדקו את כל הפרטים, סכומים, קופונים, נמענים וכתובת. אישור מבצע את ההצעה כפי שהיא. לשינוי פרטים,דחו ובקשו הצעה חדשה.</Text>{button('בדקתי,בצע בדיוק את ההצעה',()=>notify.confirm('אישור פעולה בחשבון',`הפעולה ${item.action} תבוצע בדיוק לפי הפרטים המוצגים. מחיקה או העברה עלולות להיות בלתי הפיכות.`,()=>void approve(item),'אני מאשר לבצע'))}{button('דחיית ההצעה',()=>void run(async()=>{await call({action:'reject',id:item.id});await load()}))}</View>)}
 {receipt?<View style={[styles.card,{borderColor:theme.border}]}><Text style={text}>תוצאת הפעולה,עשויה לכלול מידע רגיש:</Text><Text selectable style={[text,styles.code]}>{receipt}</Text>{button('הסתר תוצאה',()=>setReceipt(''))}</View>:null}
 <Text style={{...text,fontSize:21,fontFamily:fonts.bodyBold}}>החיבורים שלי</Text>
 {connections.map(c=><View key={c.id} style={[styles.card,{borderColor:theme.border}]}><Text style={{...text,fontFamily:fonts.bodyBold}}>{c.label}</Text><Text style={text}>{c.scopes.map(s=>AGENT_SCOPE_LABELS[s]||s).join(' • ')}</Text><Text style={text}>{c.revoked_at?'בוטל':`תוקף עד ${new Date(c.expires_at).toLocaleDateString('he-IL')}`}</Text>{!c.revoked_at&&button('ביטול החיבור',()=>notify.confirm('ביטול גישה','בקשות חדשות ייחסמו והצעות ממתינות יידחו. מידע שכבר נמסר לא יימחק אצל הספק.',()=>void run(async()=>{await call({action:'revoke',id:c.id});setToken('');await load()}),'בטל חיבור'))}</View>)}
 {button('רענון חיבורים והצעות',()=>void load())}
 </ScrollView></KeyboardAvoidingView></SafeAreaView>
}
const styles=StyleSheet.create({container:{padding:20,gap:16,maxWidth:760,width:'100%',alignSelf:'center'},row:{flexDirection:'row',gap:14,alignItems:'center',justifyContent:'flex-end'},input:{borderWidth:1,borderRadius:12,padding:12},dayChip:{flexDirection:'row-reverse',alignItems:'center',gap:6},button:{padding:13,borderRadius:12,alignItems:'center'},card:{padding:15,gap:12,borderWidth:1,borderRadius:16},code:{fontFamily:'monospace',fontSize:12,writingDirection:'ltr',textAlign:'left'}});
