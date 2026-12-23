import type { PendingOp } from "@/lib/pendingOps";

export function waitingText(online: boolean, waiting: number): string {
  if (online) return waiting === 1 ? "שומר בחשבון פעולה אחת…" : `שומר בחשבון ${waiting} פעולות…`;
  if (!waiting) return "אין חיבור. הארנק מוצג כפי שנשמר בטלפון.";
  return waiting === 1
    ? "אין חיבור. פעולה אחת נשמרה בטלפון ותישלח כשהחיבור יחזור."
    : `אין חיבור. ${waiting} פעולות נשמרו בטלפון ויישלחו כשהחיבור יחזור.`;
}

function whatItWas(op: PendingOp): string {
  const at = op.company ? ` (${op.company})` : "";
  switch (op.kind) {
    case "usage": return `דיווח שימוש של ₪${op.amount}${at}`;
    case "create": return `הוספת קופון${at}`;
    case "update": return `עריכת קופון${at}`;
    case "delete": return `מחיקת קופון${at}`;
    case "tags": return "עדכון תגיות";
  }
}

function why(reason: string): string {
  if (reason === "EXPIRED") return "עברו יותר מ-30 יום בלי חיבור, ולכן היא לא נשלחה.";
  if (reason.includes("COUPON_NOT_FOUND")) return "הקופון כבר לא נמצא בארנק.";
  return "השרת לא קיבל אותה.";
}

export function describeFailedOp(op: PendingOp): string {
  const when = new Date(op.at).toLocaleDateString("he-IL");
  return `${whatItWas(op)}, מתאריך ${when}. ${why(op.failed ?? "")} אם היא עדיין נכונה, יש לבצע אותה שוב.`;
}
