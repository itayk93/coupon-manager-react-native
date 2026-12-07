import { useEffect, useState } from "react";
import NetInfo from "@react-native-community/netinfo";

/** True unless the device reports no connection (airplane mode, no signal). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    });
    return unsubscribe;
  }, []);
  return online;
}
