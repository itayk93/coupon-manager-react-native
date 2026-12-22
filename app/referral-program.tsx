import { Redirect } from "expo-router";
import { REFERRAL_PROGRAM_AVAILABLE } from "@/lib/referralAvailability";
import { ReferralProgramScreen } from "@/screens/referral/ReferralProgramScreen";

export default function ReferralProgramRoute() {
  return REFERRAL_PROGRAM_AVAILABLE ? <ReferralProgramScreen /> : <Redirect href="/" />;
}
