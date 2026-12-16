/**
 * Supabase Auth Session Restoration Service
 * Re-activates in-memory Supabase authentication session when transitioning from
 * offline to online mode using credentials stored in terminal passcode accounts,
 * SQLite sync_metadata, or localStorage.
 */

import { registerSessionRestorer, supabaseAuth } from "../../client/supabase.js";
import {
  getCachedUserSession,
  getTerminalPasscodeAccount,
  saveTerminalPasscodeAccount,
} from "../../database/snapshotStore.js";
import {
  getUnlockedPasscodeRuntime,
  reencryptSessionWithDek,
  sealSessionForTerminalEnvelope,
  setUnlockedPasscodeRuntime,
} from "../../../shared/utils/passcodeUtils.js";
import { isCurrentNetworkOnline } from "../../sync/networkStatus.js";

let inFlightRestorePromise = null;
let lastRestoredSession = null;
let lastRestoredUserId = null;

function withAuthTimeout(promise, ms = 4000) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Auth session operation timed out")), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isMatchingUserSession(sessionUserId, cachedUserId) {
  if (!cachedUserId) return true;
  if (lastRestoredUserId && lastRestoredUserId !== cachedUserId) return false;
  if (sessionUserId && sessionUserId !== cachedUserId) return false;
  return Boolean(lastRestoredUserId === cachedUserId || sessionUserId === cachedUserId);
}

export function seedRestoredSession(session) {
  if (!session?.access_token) return;
  lastRestoredSession = session;
  lastRestoredUserId = session.user?.id || getCachedUserSession()?.user?.id || null;
}

export function clearRestoredSession() {
  lastRestoredSession = null;
  lastRestoredUserId = null;
  inFlightRestorePromise = null;
}

function decodeJwtExpiryMs(accessToken) {
  try {
    const payloadSegment = String(accessToken || "").split(".")[1];
    if (!payloadSegment) return 0;
    const base64 = payloadSegment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const exp = Number(JSON.parse(json)?.exp || 0);
    return exp > 0 ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function isSessionTokenFresh(session, minValidityMs = 60000) {
  if (!session?.access_token) return false;
  const expiresAtMs = session.expires_at
    ? Number(session.expires_at) * 1000
    : decodeJwtExpiryMs(session.access_token);
  if (expiresAtMs > 0) {
    return expiresAtMs - Date.now() > minValidityMs;
  }
  // Unknown expiry: treat as not fresh so callers re-verify via Supabase instead of trusting it.
  return false;
}

async function performSessionRestore() {
  try {
    if (!isCurrentNetworkOnline()) {
      return null;
    }

    // 1. Identify candidate user from local session cache first
    const cached = getCachedUserSession();
    const cachedUserId = cached?.user?.id || null;

    // Fast path: if we already have a verified fresh session in memory for this user, return it immediately
    if (
      lastRestoredSession?.access_token &&
      isMatchingUserSession(lastRestoredSession?.user?.id, cachedUserId) &&
      isSessionTokenFresh(lastRestoredSession)
    ) {
      return lastRestoredSession;
    }

    // 2. Gather candidate session tokens from in-memory unlocked passcode runtime or Supabase storage
    let candidateSession = null;
    let candidateAccount = null;

    if (cachedUserId) {
      candidateAccount = getTerminalPasscodeAccount(cachedUserId);
      const runtime = getUnlockedPasscodeRuntime(cachedUserId);
      if (runtime?.session?.refresh_token || runtime?.session?.access_token) {
        candidateSession = runtime.session;
      }
    }

    // Check localStorage for Supabase stored auth token (sb-*-auth-token)
    if (!candidateSession?.refresh_token && typeof localStorage !== "undefined") {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) {
            const raw = localStorage.getItem(key);
            if (raw) {
              const parsed = JSON.parse(raw);
              const parsedUserId = parsed?.user?.id || null;
              if (
                (parsed?.refresh_token || parsed?.access_token) &&
                (!cachedUserId || !parsedUserId || parsedUserId === cachedUserId)
              ) {
                candidateSession = {
                  access_token: parsed.access_token || "",
                  refresh_token: parsed.refresh_token || "",
                  expires_at: parsed.expires_at,
                };
                break;
              }
            }
          }
        }
      } catch (e) {
        console.warn("localStorage Supabase auth token scan warning:", e);
      }
    }

    // 3. Check if Supabase client already has an active valid session for the current user
    try {
      const { data: existingData } = await withAuthTimeout(supabaseAuth.auth.getSession(), 4000);
      const activeSession = existingData?.session;
      const activeUserId = activeSession?.user?.id || null;
      const isMatchingUser = !cachedUserId || !activeUserId || activeUserId === cachedUserId;

      if (activeSession?.access_token && isMatchingUser) {
        if (isSessionTokenFresh(activeSession)) {
          lastRestoredSession = activeSession;
          lastRestoredUserId = activeUserId || cachedUserId;
          return activeSession;
        }
        if (activeSession.refresh_token) {
          const { data: refreshed, error: refErr } = await withAuthTimeout(
            supabaseAuth.auth.refreshSession(),
            6000
          );
          if (!refErr && refreshed?.session) {
            lastRestoredSession = refreshed.session;
            lastRestoredUserId = refreshed.session.user?.id || cachedUserId;
            return refreshed.session;
          }
          if (isSessionTokenFresh(activeSession, 5000)) {
            lastRestoredSession = activeSession;
            lastRestoredUserId = activeUserId || cachedUserId;
            return activeSession;
          }
        }
      }
    } catch (err) {
      console.warn("Supabase active session check warning:", err?.message || err);
      // Return the unverified candidate for this call only; never cache it as a verified session.
      if (isSessionTokenFresh(candidateSession)) {
        return candidateSession;
      }
    }

    // 4. If a candidate session with refresh_token was found, restore it into Supabase Auth
    if (candidateSession?.refresh_token) {
      try {
        const { data: restoredData, error: restoreError } = await withAuthTimeout(
          supabaseAuth.auth.setSession({
            access_token: candidateSession.access_token || "",
            refresh_token: candidateSession.refresh_token,
          }),
          6000
        );

        if (!restoreError && restoredData?.session) {
          const targetUserId =
            candidateAccount?.userId || cachedUserId || restoredData.session.user?.id;
          lastRestoredSession = restoredData.session;
          lastRestoredUserId = targetUserId || null;
          if (targetUserId) {
            const runtime = getUnlockedPasscodeRuntime(targetUserId);
            const existingAcc = getTerminalPasscodeAccount(targetUserId) || candidateAccount;
            if (runtime?.dekKey || runtime?.session) {
              setUnlockedPasscodeRuntime(targetUserId, {
                dekKey: runtime?.dekKey || null,
                session: restoredData.session,
              });
            }
            if (existingAcc && restoredData.session?.refresh_token) {
              let rotatedEnvelope = null;
              if (runtime?.dekKey && existingAcc.encryptedSession?.wrappedDek) {
                rotatedEnvelope = await reencryptSessionWithDek(
                  runtime.dekKey,
                  existingAcc.encryptedSession,
                  restoredData.session
                ).catch(() => null);
              } else if (existingAcc.passcodeHash) {
                rotatedEnvelope = await sealSessionForTerminalEnvelope({
                  userId: targetUserId,
                  passcodeHash: existingAcc.passcodeHash,
                  dekKey: runtime?.dekKey || null,
                  existingEnvelope: existingAcc.encryptedSession || null,
                  session: restoredData.session,
                }).catch(() => null);
              }
              if (rotatedEnvelope) {
                saveTerminalPasscodeAccount({
                  user: existingAcc.user || restoredData.session.user,
                  profile: existingAcc.profile,
                  passcodeHash: existingAcc.passcodeHash,
                  encryptedSession: rotatedEnvelope,
                });
              }
            }
          }
          return restoredData.session;
        } else if (restoreError) {
          console.warn("supabaseAuth.setSession error during restore:", restoreError?.message || restoreError);
        }
      } catch (setErr) {
        console.warn("Supabase session restore attempt failed:", setErr?.message || setErr);
      }
    }

    // setSession failed or was unavailable: hand back the unverified token for this call
    // only, without caching it in the verified fast path.
    if (isSessionTokenFresh(candidateSession)) {
      return candidateSession;
    }

    return null;
  } catch (err) {
    console.warn("restoreSupabaseSessionIfAvailable error:", err);
    return null;
  }
}

export const restoreSupabaseSessionIfAvailable = async () => {
  // Share one in-flight restore across concurrent requests (e.g. Dashboard Promise.all on boot/login)
  if (inFlightRestorePromise) {
    return inFlightRestorePromise;
  }

  const restorePromise = performSessionRestore().finally(() => {
    if (inFlightRestorePromise === restorePromise) {
      inFlightRestorePromise = null;
    }
  });
  inFlightRestorePromise = restorePromise;

  return restorePromise;
};

registerSessionRestorer(restoreSupabaseSessionIfAvailable);
