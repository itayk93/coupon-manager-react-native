import { Redirect } from "expo-router";
import { REFERRAL_PROGRAM_AVAILABLE } from "@/lib/referralAvailability";
import { InviteScreen } from "@/screens/referral/InviteScreen";

export default function InviteRoute() {
  return REFERRAL_PROGRAM_AVAILABLE ? <InviteScreen /> : <Redirect href="/" />;
}
