import NetInfo from "@react-native-community/netinfo";

/** The device itself reports no connection, so a request would only burn time. */
export async function isOffline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === false || state.isInternetReachable === false;
  } catch {
    return false;
  }
}

/** The request did not get an answer. It may still have reached the server. */
export class NoAnswerError extends Error {
  constructor(message = "אין תשובה מהשרת. בדקו את החיבור ונסו שוב.") {
    super(message);
    this.name = "NoAnswerError";
  }
}

const NETWORK_ERROR_NAMES = new Set(["NoAnswerError", "FunctionsFetchError", "AuthRetryableFetchError"]);
const NETWORK_ERROR_TEXT = /network request failed|failed to fetch|fetch failed|load failed|networkerror|network connection was lost/i;

/**
 * True when the server never answered, as opposed to answering "no". Only the
 * first kind may be kept for later: a refusal would be refused again.
 */
export function isNetworkFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message, code } = error as { name?: string; message?: string; code?: string };
  if (name && NETWORK_ERROR_NAMES.has(name)) return true;
  // PostgREST puts a code on everything it answers; a dropped request has none.
  return !code && NETWORK_ERROR_TEXT.test(message ?? "");
}

/** Rejects with NoAnswerError when `work` is still open after `ms`. */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new NoAnswerError()), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
