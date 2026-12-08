import React,{useEffect,useRef,useState}from'react';
import { View, ScrollView, Pressable, ActivityIndicator, Linking, Platform } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import{SafeAreaView}from'react-native-safe-area-context';
import{useLocalSearchParams,useRouter}from'expo-router';
import{useAuth}from'@/contexts/AuthContext';
import{useAppTheme}from'@/contexts/ThemeContext';
import{manageAgent,AGENT_SCOPE_LABELS}from'@/lib/agentConnections';
import{AppSwitch}from'@/components/ui/AppSwitch';
import{fonts}from'@/lib/theme';
type RequestInfo={client_name:string;redirect_uri:string;requested_scopes:string[];expires_at:string;resource:string};
export default function AgentAuthorize(){
 const{request_id}=useLocalSearchParams<{request_id:string}>(),{user}=useAuth(),{theme}=useAppTheme(),router=useRouter();
 const[info,setInfo]=useState<RequestInfo|null>(null),[scopes,setScopes]=useState<string[]>([]),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const generation=useRef(0);
 useEffect(()=>{const g=++generation.current;setInfo(null);setScopes([]);setConsent(false);setError('');if(!user?.email||!request_id)return;manageAgent({request_id},user.email,'agent-oauth/inspect').then(r=>{if(g!==generation.current)return;setInfo(r);setScopes(r.requested_scopes.filter((s:string)=>s==='wallet.read'))}).catch(()=>{if(g===generation.current)setError('בקשת החיבור פגה או אינה תקינה. יש להתחיל מחדש בכלי החיצוני.')});return()=>{generation.current++}},[user?.id,user?.email,request_id]);
 const text={fontFamily:fonts.body,color:theme.text,textAlign:'right'as const,fontSize:16,lineHeight:26};
 async function approve(){if(!user?.email||!info||!consent||!scopes.length||busy)return;const g=generation.current;setBusy(true);setError('');try{const r=await manageAgent({request_id,confirmed:true,consent_version:'coupon-agent-v1',scopes},user.email,'agent-oauth/consent');if(g!==generation.current)return;
  const target=new URL(r.redirect_uri),expected=new URL(info.redirect_uri);if(target.origin!==expected.origin||target.pathname!==expected.pathname)throw Error('invalid redirect');
  if(Platform.OS==='web'&&typeof window!=='undefined')window.location.assign(r.redirect_uri);else await Linking.openURL(r.redirect_uri);
 }catch{if(g===generation.current)setError('לא ניתן להשלים את החיבור. אין לנסות לשנות את הכתובת; התחילו מחדש בכלי החיצוני.')}finally{if(g===generation.current)setBusy(false)}}
 return <SafeAreaView style={{flex:1,backgroundColor:theme.background}}><ScrollView contentContainerStyle={{padding:24,gap:18,maxWidth:760,width:'100%',alignSelf:'center'}}>
 <Text style={{...text,fontSize:28,fontFamily:fonts.bodyBold}}>אישור חיבור כלי חיצוני</Text>
 <Text style={text}>חשבון: {user?.email}</Text>{error?<Text accessibilityRole="alert"style={{...text,color:theme.danger}}>{error}</Text>:null}
 {!info&&!error?<ActivityIndicator/>:null}{info?<>
 <View style={{borderWidth:1,borderColor:theme.border,borderRadius:16,padding:18,gap:12}}><Text style={{...text,fontFamily:fonts.bodyBold}}>{info.client_name}</Text><Text style={text}>השם נמסר על ידי הכלי ואינו מעיד על אימות זהותו. בדקו שהתחלתם את החיבור בעצמכם ושהיעד מוכר לכם.</Text><Text style={text}>יעד החזרה: {new URL(info.redirect_uri).hostname}</Text><Text selectable style={{...text,fontSize:12,writingDirection:'ltr',textAlign:'left'}}>{info.redirect_uri}</Text>{['localhost','127.0.0.1','[::1]'].includes(new URL(info.redirect_uri).hostname)?<Text style={{...text,color:theme.danger}}>זהו יעד במחשב המקומי. תהליך אחר במחשב עלול להתחזות לכלי המבקש.</Text>:null}</View>
 <Text style={text}>בחרו רק את ההרשאות הנחוצות. קריאות ימסרו מידע לפי בחירתכם; שינויים ימתינו לאישור נפרד בחשבון. ביטול חיבור עוצר בקשות חדשות, לא מחזיר מידע שכבר נמסר ולא עוצר פעולה שהחלה. גישה זו תקפה לשעה, ללא חידוש אוטומטי.</Text>
 {info.requested_scopes.map(scope=><View key={scope}style={{flexDirection:'row',gap:14,alignItems:'center'}}><AppSwitch value={scopes.includes(scope)}onValueChange={v=>setScopes(prev=>v?[...new Set([...prev,scope,...(scope==='secrets.read'?['wallet.read']:[])])].filter(s=>info.requested_scopes.includes(s)):prev.filter(s=>s!==scope&&(scope!=='wallet.read'||s!=='secrets.read')))}/><Text style={{...text,flex:1}}>{AGENT_SCOPE_LABELS[scope]||scope}</Text></View>)}
 <Text style={text}>פרטי החיבור נשמרים עד מחיקת החשבון. המפתח נשמר כגיבוב. הצעות ותוצאות נשמרות מוצפנות עד פקיעת התוקף וניקוי יומי; יומן ללא תוכן בקשה נשמר עד 90 יום. אין בכך הסכמה ל-AI או לשיווק. פעולת AI דורשת גם הסכמה נפרדת ועלולה להיות בתשלום.</Text>
 <View style={{flexDirection:'row',gap:14,alignItems:'center'}}><AppSwitch value={consent}onValueChange={setConsent}/><Text style={{...text,flex:1}}>אני מאשר למסור לכלי הזה מידע לפי ההרשאות שסימנתי.</Text></View>
 <Pressable accessibilityRole="button"disabled={!consent||!scopes.length||busy}onPress={()=>void approve()}style={{padding:16,borderRadius:14,backgroundColor:theme.primary,opacity:!consent||!scopes.length||busy?0.5:1}}><Text style={{...text,color:'#fff',textAlign:'center'}}>אישור וחזרה לכלי</Text></Pressable>
 </>:null}<Pressable accessibilityRole="button"onPress={()=>router.replace('/agent-connections')}style={{padding:16}}><Text style={text}>לא מאשר, חזרה לחיבורים שלי</Text></Pressable>
 </ScrollView></SafeAreaView>
}
