import { Platform } from "react-native";

/**
 * The partner program pays for bringing people in, so it stays out of the iOS
 * app. It works as before on the web and on Android, and an invite link still
 * opens registration everywhere.
 */
export const REFERRAL_PROGRAM_AVAILABLE = Platform.OS !== "ios";
