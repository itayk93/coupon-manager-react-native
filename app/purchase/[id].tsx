import React,{useEffect,useState} from 'react';
import { ScrollView, Pressable } from 'react-native';
import {useLocalSearchParams,useRouter} from 'expo-router';
import {SafeAreaView} from 'react-native-safe-area-context';
import {supabase} from '@/integrations/supabase/client';
import {useAuth} from '@/contexts/AuthContext';
import {useAppTheme} from '@/contexts/ThemeContext';
import {fonts} from '@/lib/theme';
import { AppText as Text } from '@/components/AppText';
export default function PurchaseDetails(){
 const{id}=useLocalSearchParams<{id:string}>(),{user}=useAuth(),{theme}=useAppTheme(),router=useRouter();const[data,setData]=useState<any>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;setData(null);setError('');if(!user)return;void(async()=>{const{data,error}=await(supabase as any).from('coupon_purchases').select('receipt').eq('id',id).eq('user_id',user.id).single();if(active){if(error)setError('הרכישה לא נמצאה או שאין גישה אליה');else setData(data.receipt)}})();return()=>{active=false}},[id,user?.id]);
 const text={fontFamily:fonts.body,color:theme.text,textAlign:'right' as const,fontSize:16,lineHeight:26};
 return <SafeAreaView style={{flex:1,backgroundColor:theme.background}}><ScrollView contentContainerStyle={{padding:24,gap:16,maxWidth:700,width:'100%',alignSelf:'center'}}><Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={{...text,color:theme.primary}}>חזרה</Text></Pressable><Text style={{...text,fontFamily:fonts.bodyBold,fontSize:26}}>פרטי רכישה</Text>{error?<Text accessibilityRole="alert" style={text}>{error}</Text>:!data?<Text style={text}>טוען...</Text>:<><Text style={text}>{data.place_name}</Text><Text style={text}>{data.place_address}</Text><Text style={text}>{new Date(data.occurred_at).toLocaleString('he-IL')}</Text><Text style={{...text,fontFamily:fonts.bodyBold}}>סה"כ מומש:{Number(data.total).toFixed(2)}₪</Text>{data.items.map((item:any)=><Pressable key={item.coupon_id} accessibilityRole="button" onPress={()=>router.push(`/coupons/${item.coupon_id}` as any)} style={{padding:16,borderRadius:14,borderWidth:1,borderColor:theme.border}}><Text style={text}>{item.company}</Text><Text style={text}>מומש:{Number(item.amount).toFixed(2)}₪ · נותר:{Number(item.remaining).toFixed(2)}₪</Text></Pressable>)}</>}</ScrollView></SafeAreaView>
}
