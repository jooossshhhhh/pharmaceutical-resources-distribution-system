export const AUTH_SESSION_REQUIRED_MESSAGE =
  "Your online session needs to be refreshed. Please sign in again to update protected records.";

const PROTECTED_SUPABASE_PATHS = ["/rest/v1/", "/storage/v1/object"];

export function shouldRestoreSessionForRequest(input) {
  const url = typeof input === "string" ? input : input?.url || "";
  if (!url.includes(".supabase.co")) return false;
  if (url.includes("/auth/v1/")) return false;

  return PROTECTED_SUPABASE_PATHS.some((path) => url.includes(path));
}

function hasCachedIdentity(cachedSession) {
  return Boolean(cachedSession?.user?.id || cachedSession?.profile?.id);
}

function extractAuthorizationHeader(headers) {
  if (!headers) return "";
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    return headers.get("Authorization") || headers.get("authorization") || "";
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => String(k).toLowerCase() === "authorization");
    return found ? String(found[1] || "") : "";
  }
  if (typeof headers === "object") {
    return String(headers.Authorization || headers.authorization || "");
  }
  return "";
}

function isJwtUnexpired(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payloadJson =
      typeof atob === "function"
        ? atob(padded)
        : globalThis.Buffer
          ? globalThis.Buffer.from(padded, "base64").toString("utf8")
          : "";
    const payload = JSON.parse(payloadJson);
    if (!payload || typeof payload !== "object") return false;
    if (payload.role === "anon") return false;
    if (typeof payload.exp === "number") {
      return payload.exp * 1000 > Date.now() + 5000;
    }
    return Boolean(payload.sub);
  } catch {
    return false;
  }
}

function hasValidPreattachedUserToken(headers, anonKey) {
  const authHeader = extractAuthorizationHeader(headers);
  if (!authHeader.toLowerCase().startsWith("bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token || (anonKey && token === anonKey)) return false;
  return isJwtUnexpired(token);
}

export function createAuthSessionRequiredError() {
  const error = new Error(AUTH_SESSION_REQUIRED_MESSAGE);
  error.code = "AUTH_SESSION_REQUIRED";
  return error;
}

export function createAuthenticatedFetch({
  fetchImpl,
  restoreSession,
  getCachedSession,
  isOnline,
  anonKey = null,
}) {
  return async (input, init) => {
    const shouldRestore =
      shouldRestoreSessionForRequest(input) &&
      isOnline?.() &&
      hasCachedIdentity(getCachedSession?.());

    if (shouldRestore) {
      const session = await restoreSession();
      if (!session?.access_token) {
        if (!hasValidPreattachedUserToken(init?.headers, anonKey)) {
          throw createAuthSessionRequiredError();
        }
      } else if (init?.headers) {
        if (typeof Headers !== "undefined" && init.headers instanceof Headers) {
          init.headers.set("Authorization", `Bearer ${session.access_token}`);
        } else if (Array.isArray(init.headers)) {
          const idx = init.headers.findIndex(
            ([k]) => String(k).toLowerCase() === "authorization"
          );
          if (idx >= 0) {
            init.headers[idx] = ["Authorization", `Bearer ${session.access_token}`];
          } else {
            init.headers.push(["Authorization", `Bearer ${session.access_token}`]);
          }
        } else if (typeof init.headers === "object") {
          init.headers = {
            ...init.headers,
            Authorization: `Bearer ${session.access_token}`,
          };
        }
      }
    }

    if (init?.signal || typeof AbortController === "undefined") {
      return fetchImpl(input, init);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new Error("Network request timed out")), 20000);
    try {
      return await fetchImpl(input, { ...(init || {}), signal: controller.signal });
    } finally {
      clearTimeout(timeoutId);
    }
  };
}
