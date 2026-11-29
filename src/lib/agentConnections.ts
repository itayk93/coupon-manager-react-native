import { supabase } from '@/integrations/supabase/client';
/** Pin before network access and before returning sensitive results to a screen. */
export async function manageAgent<T=any>(body: Record<string,unknown>,expectedOwnerEmail?:string,functionName='manage-agent-connections'):Promise<T>{
 const initial=await supabase.auth.getSession();const session=initial.data.session;
 if(initial.error||!session||(expectedOwnerEmail&&session.user.email?.toLowerCase()!==expectedOwnerEmail.toLowerCase()))throw new Error('החשבון השתנה. יש לפתוח מחדש את המסך');
 const canonical=await supabase.auth.getUser(session.access_token);
 if(canonical.error||canonical.data.user?.id!==session.user.id)throw new Error('נדרשת התחברות מחדש');
 const fresh=await supabase.auth.getSession();
 if(fresh.error||fresh.data.session?.user.id!==session.user.id||fresh.data.session.access_token!==session.access_token)throw new Error('החשבון השתנה. יש לנסות שוב');
 const {data,error}=await supabase.functions.invoke(functionName,{body,headers:{Authorization:`Bearer ${session.access_token}`}});
 const active=await supabase.auth.getSession();
 if(active.error||active.data.session?.user.id!==session.user.id)throw new Error('החשבון השתנה. התוצאה לא תוצג בחשבון אחר');
 if(error)throw new Error('הבקשה לא הושלמה. אם אושרה פעולה, יש לבדוק את החשבון לפני ניסיון נוסף.');
 if(data?.error)throw new Error(data.error);return data;
}
export const AGENT_SCOPE_LABELS:Record<string,string>={
 'notifications.write':'סימון והסתרת התראות בחשבון',
 'ai.invoke':'הצעת פענוח בתשלום דרך OpenAI, בכפוף להסכמה נפרדת',
 'wallet.read':'קריאת הארנק והיסטוריית שיתוף','secrets.read':'חשיפת קודי קופון, תיאורים, קישורים ופרטי מימוש',
 'wallet.write':'הוספה, עריכה ושחזור קופונים','wallet.delete':'העברה לסל ומחיקה סופית','usage.write':'רישום רכישה ומימושים',
 'sharing.write':'שיתוף, העברה וקבלת קופונים','sales.write':'רישום מכירה','preferences.write':'שינוי ערוצי התראות',
 'profile.write':'עריכת שם ותיאור פרופיל','locations.read':'מקומות מימוש שמורים והצעת חיפוש ב-Google שעלול להיות בתשלום','account.export':'הצעת ייצוא חשבון מלא, כולל קודים',
 'account.delete':'הצעת מחיקת חשבון לצמיתות',
};
