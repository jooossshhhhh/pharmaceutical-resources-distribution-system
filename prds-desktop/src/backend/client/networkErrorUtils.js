const CONNECTIVITY_MESSAGES = [
  "failed to fetch",
  "fetch failed",
  "networkerror",
  "network request failed",
  "the operation was aborted",
  "request timed out",
  "sync timeout",
  "load failed",
];

export const isConnectivityError = (error) => {
  if (error?.name === "AbortError" || error?.code === "ETIMEDOUT") {
    return true;
  }
  const message = String(error?.message || error || "").toLowerCase();

  return CONNECTIVITY_MESSAGES.some((fragment) => message.includes(fragment));
};

export const getMutationFailureStatus = (error) =>
  isConnectivityError(error) ? "PENDING" : "FAILED";
