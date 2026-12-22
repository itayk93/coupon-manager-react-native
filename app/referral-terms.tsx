import { Redirect } from "expo-router";
import { REFERRAL_PROGRAM_AVAILABLE } from "@/lib/referralAvailability";
import { ReferralTermsScreen } from "@/screens/referral/ReferralTermsScreen";

export default function ReferralTermsRoute() {
  return REFERRAL_PROGRAM_AVAILABLE ? <ReferralTermsScreen /> : <Redirect href="/" />;
}
