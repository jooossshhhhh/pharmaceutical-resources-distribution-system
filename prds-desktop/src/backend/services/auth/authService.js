import { supabaseAuth } from "../../client/supabase.js";
import {
  clearUserSession,
  getCachedUserSession,
  getLastLoginTimestamp,
  getTerminalPasscodeAccount,
  recordLoginTimestamp,
  removeTerminalPasscodeAccount,
  restoreSnapshotsFromSqlite,
  saveTerminalPasscodeAccount,
  saveUserSession,
} from "../../database/snapshotStore.js";
import { getAuthErrorMessage as getAuthErrorMessageFromUtils } from "@shared/utils/authErrorUtils";
import { isPhilippineMobileNumber } from "@shared/utils/authRegistrationUtils";
import { signOutCurrentSession } from "./authSessionUtils.js";
import {
  clearRestoredSession,
  seedRestoredSession,
} from "./authSessionRestore.js";
import { syncTerminalPasscodeFromAuth } from "./passcodeSessionSync.js";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  GOOGLE_OAUTH_RETURN_PATH_KEY,
  normalizeGoogleOAuthReturnPath,
} from "./googleOAuthUtils.js";
import {
  clearUnlockedPasscodeRuntime,
  encryptPasscodeSessionEnvelope,
  hashPasscode,
  isDifferentFromCurrentPasscode,
  reencryptSessionWithDek,
  setUnlockedPasscodeRuntime,
  unwrapPasscodeSessionEnvelope,
  verifyPasscodeHash,
} from "@shared/utils/passcodeUtils";
import { isCurrentNetworkOnline } from "../../sync/networkStatus.js";
import { isConnectivityError } from "../../client/networkErrorUtils.js";

export { isPhilippineMobileNumber };

const withShortAuthTimeout = (promise, timeoutMs = 4000) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Network request timed out")), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
};

const recordAuthActivity = async (action, details = null) => {
  if (!isCurrentNetworkOnline()) return;
  // Database record_activity_log only accepts 'User Signed In' and 'User Signed Out' for Authentication module
  if (action !== "User Signed In" && action !== "User Signed Out") return;
  try {
    await withShortAuthTimeout(
      supabaseAuth.rpc("record_activity_log", {
        p_action: action,
        p_module: "Authentication",
        p_details: details || `${action}.`,
      }),
      2500
    );
  } catch (err) {
    console.warn("Authentication activity log failed:", err);
  }
};

export const normalizePhoneNumber = (phoneNumber) => {
  const digitsOnly = phoneNumber.replace(/\D/g, "");

  if (!digitsOnly) {
    return "";
  }

  if (digitsOnly.startsWith("63")) {
    return `0${digitsOnly.slice(2)}`;
  }

  if (digitsOnly.startsWith("0")) {
    return digitsOnly;
  }

  return `0${digitsOnly}`;
};

export const toPhilippineE164PhoneNumber = (phoneNumber) => {
  return `+63${normalizePhoneNumber(phoneNumber).slice(1)}`;
};

export const sendPhoneOtp = async (
  phoneNumber,
  { shouldCreateUser = true } = {}
) => {
  const { data, error } = await supabaseAuth.auth.signInWithOtp({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
    options: {
      shouldCreateUser,
    },
  });

  if (error) {
    throw error;
  }

  return data;
};

export const sendEmailOtp = async (
  email,
  { shouldCreateUser = false } = {}
) => {
  const { data, error } = await supabaseAuth.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser,
    },
  });

  if (error) {
    throw error;
  }

  return data;
};

export const checkPasswordResetEligibility = async (email) => {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) {
    return "NOT_FOUND";
  }

  const { data, error } = await supabaseAuth.rpc("check_password_reset_eligibility", {
    p_email: cleanEmail,
  });

  if (error) {
    // If the RPC has not yet been deployed to an environment, allow the fallback flow
    const msg = String(error?.message || "").toLowerCase();
    if (error?.code === "PGRST202" || msg.includes("could not find the function")) {
      return "ELIGIBLE";
    }
    throw error;
  }

  return typeof data === "string" ? data.toUpperCase() : "NOT_FOUND";
};

export const checkPasswordResetCompleted = async (email, requestedAtIso) => {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !requestedAtIso) {
    return false;
  }

  try {
    const { data, error } = await supabaseAuth.rpc("check_password_reset_completed", {
      p_email: cleanEmail,
      p_requested_at: requestedAtIso,
    });
    if (error) {
      return false;
    }
    return Boolean(data);
  } catch {
    return false;
  }
};

export const sendPasswordResetEmail = async (email) => {
  const publicBaseUrl = (import.meta.env.VITE_PUBLIC_SITE_URL || window.location.origin).replace(/\/+$/, "");
  const redirectTo = `${publicBaseUrl}/reset-password`;
  const supabaseUrl = (supabaseAuth?.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseAnonKey = supabaseAuth?.supabaseKey || import.meta.env.VITE_SUPABASE_ANON_KEY || "";

  // Call /auth/v1/recover without a PKCE code_challenge so reset links requested
  // from PRDS Desktop (WebView2) can be opened and verified in any external browser
  // (Chrome, Brave, Edge, mobile) without failing due to a missing local code_verifier.
  if (supabaseUrl && supabaseAnonKey && typeof fetch === "function") {
    const response = await fetch(
      `${supabaseUrl}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
      {
        method: "POST",
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email }),
      }
    );

    if (!response.ok) {
      let payload = {};
      try {
        payload = await response.json();
      } catch {
        // ignore non-JSON error body
      }
      const err = new Error(
        payload?.msg ||
          payload?.error_description ||
          payload?.message ||
          `Password reset request failed (${response.status})`
      );
      err.status = response.status;
      err.code = payload?.error_code || payload?.code;
      throw err;
    }

    try {
      return await response.json();
    } catch {
      return {};
    }
  }

  const { data, error } = await supabaseAuth.auth.resetPasswordForEmail(email, {
    redirectTo,
  });

  if (error) {
    throw error;
  }

  return data;
};

export const signUpWithPhonePassword = async ({
  phoneNumber,
  password,
}) => {
  const { data, error } = await supabaseAuth.auth.signUp({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
    password,
  });

  if (error) {
    throw error;
  }

  return data;
};

export const signInWithPhonePassword = async ({
  phoneNumber,
  password,
}) => {
  const { data, error } = await supabaseAuth.auth.signInWithPassword({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
    password,
  });

  if (error) {
    throw error;
  }

  seedRestoredSession(data?.session);
  const now = new Date().toISOString();
  recordLoginTimestamp(now, data?.user?.id);
  if (data?.user) {
    data.user.last_sign_in_at = now;
  }
  await syncTerminalPasscodeFromAuth(data);
  await recordAuthActivity("User Signed In");
  return data;
};

export const signInWithEmailPassword = async ({
  email,
  password,
}) => {
  const { data, error } = await supabaseAuth.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    throw error;
  }

  seedRestoredSession(data?.session);
  const now = new Date().toISOString();
  recordLoginTimestamp(now, data?.user?.id);
  if (data?.user) {
    data.user.last_sign_in_at = now;
  }
  await syncTerminalPasscodeFromAuth(data);
  await recordAuthActivity("User Signed In");
  return data;
};

export const signInWithUnifiedPassword = async ({ identifier, password }) => {
  const cleanEmail = (identifier || "").trim().toLowerCase();
  return await signInWithEmailPassword({ email: cleanEmail, password });
};


export const verifyPhoneOtp = async ({
  phoneNumber,
  verificationCode,
}) => {
  const { data, error } = await supabaseAuth.auth.verifyOtp({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
    token: (verificationCode || "").trim(),
    type: "sms",
  });

  if (error) {
    throw error;
  }

  seedRestoredSession(data?.session);
  const now = new Date().toISOString();
  recordLoginTimestamp(now, data?.user?.id);
  if (data?.user) {
    data.user.last_sign_in_at = now;
  }
  await syncTerminalPasscodeFromAuth(data);
  await recordAuthActivity("User Signed In");
  return data;
};

export const verifyEmailOtp = async ({
  email,
  type = "email",
  verificationCode,
}) => {
  const { data, error } = await supabaseAuth.auth.verifyOtp({
    email: (email || "").trim().toLowerCase(),
    token: (verificationCode || "").trim(),
    type,
  });

  if (error) {
    throw error;
  }

  seedRestoredSession(data?.session);
  const now = new Date().toISOString();
  recordLoginTimestamp(now, data?.user?.id);
  if (data?.user) {
    data.user.last_sign_in_at = now;
  }
  await syncTerminalPasscodeFromAuth(data);
  if (type !== "signup") {
    await recordAuthActivity("User Signed In");
  }
  return data;
};

export const resendSignupEmailOtp = async (email) => {
  const cleanEmail = (email || "").trim().toLowerCase();
  const { data, error } = await supabaseAuth.auth.resend({
    email: cleanEmail,
    type: "signup",
  });

  if (error) {
    throw error;
  }

  return data;
};

export const updateUserPhone = async (phoneNumber) => {
  const { data, error } = await supabaseAuth.auth.updateUser({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
  });

  if (error) {
    throw error;
  }

  return data;
};

export const verifyPhoneChangeOtp = async ({
  phoneNumber,
  verificationCode,
}) => {
  const { data, error } = await supabaseAuth.auth.verifyOtp({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
    token: (verificationCode || "").trim(),
    type: "phone_change",
  });

  if (error) {
    throw error;
  }

  return data;
};

export const resendPhoneChangeOtp = async (phoneNumber) => {
  const { data, error } = await supabaseAuth.auth.resend({
    phone: toPhilippineE164PhoneNumber(phoneNumber),
    type: "phone_change",
  });

  if (error) {
    throw error;
  }

  return data;
};

export const updateUserPassword = async (password) => {
  const { data, error } = await supabaseAuth.auth.updateUser({
    password,
    data: {
      password_reset_completed_at: new Date().toISOString(),
    },
  });

  if (error) {
    throw error;
  }

  return data;
};

export const logOwnPasswordChange = async () => {
  const { error } = await supabaseAuth.rpc("log_own_password_change");

  if (error) {
    throw error;
  }
};

const PASSCODE_MAX_ATTEMPTS = 5;
const PASSCODE_LOCKOUT_MS = 60 * 1000;
const PASSCODE_LOCKOUT_STORAGE_KEY = "prds_passcode_lockouts_v1";
const passcodeAttemptTracker = new Map();

function readPersistedLockouts() {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(PASSCODE_LOCKOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedLockouts(mapObj) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PASSCODE_LOCKOUT_STORAGE_KEY, JSON.stringify(mapObj));
  } catch {
    // Ignore storage quota errors on lockout metadata
  }
}

function getAttemptState(attemptKey) {
  const persisted = readPersistedLockouts()[attemptKey] || null;
  const inMemory = passcodeAttemptTracker.get(attemptKey) || null;
  if (!persisted && !inMemory) return null;
  if (persisted && inMemory) {
    const lockedUntil = Math.max(persisted.lockedUntil || 0, inMemory.lockedUntil || 0) || null;
    const count = Math.max(persisted.count || 0, inMemory.count || 0);
    return { count, lockedUntil };
  }
  return persisted || inMemory;
}

function saveAttemptState(attemptKey, state) {
  passcodeAttemptTracker.set(attemptKey, state);
  const all = readPersistedLockouts();
  all[attemptKey] = state;
  writePersistedLockouts(all);
}

export const resetPasscodeLockout = (identifier = null) => {
  if (!identifier) {
    passcodeAttemptTracker.clear();
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.removeItem(PASSCODE_LOCKOUT_STORAGE_KEY);
      } catch {
        // Storage unavailable — ignore.
      }
    }
    return;
  }
  const key = String(identifier).trim().toLowerCase();
  passcodeAttemptTracker.delete(key);
  const all = readPersistedLockouts();
  if (Object.prototype.hasOwnProperty.call(all, key)) {
    delete all[key];
    writePersistedLockouts(all);
  }
};

export const signInWithPasscode = async ({ identifier, passcode }) => {
  const cleanPasscode = (passcode || "").trim();
  if (!cleanPasscode || !/^\d{6}$/.test(cleanPasscode)) {
    throw new Error("Passcode must be exactly 6 numeric digits.");
  }

  const cleanIdentifier = (identifier || "").trim();
  if (!cleanIdentifier) {
    throw new Error("Please enter your Phone Number or Email address.");
  }

  // Resolve account first and key lockouts by immutable userId so cycling aliases
  // (email vs 09xx vs +63xx) cannot bypass brute-force throttling.
  const account = getTerminalPasscodeAccount(cleanIdentifier);
  const attemptKey = account?.userId || cleanIdentifier.toLowerCase();
  const attemptState = getAttemptState(attemptKey);
  if (attemptState && attemptState.lockedUntil && Date.now() < attemptState.lockedUntil) {
    const remainingSec = Math.max(1, Math.ceil((attemptState.lockedUntil - Date.now()) / 1000));
    throw new Error(
      `Too many failed passcode attempts. Please wait ${remainingSec} seconds or sign in using Password or OTP.`
    );
  }

  if (!account || !account.passcodeHash) {
    throw new Error(
      "No passcode configured on this device for this account. Please sign in using Password or OTP verification first, then configure your passcode."
    );
  }

  const isValid = await verifyPasscodeHash(cleanPasscode, account.passcodeHash);
  if (!isValid) {
    const priorCount =
      attemptState?.lockedUntil && Date.now() >= attemptState.lockedUntil
        ? 0
        : attemptState?.count || 0;
    const nextCount = priorCount + 1;
    if (nextCount >= PASSCODE_MAX_ATTEMPTS) {
      saveAttemptState(attemptKey, {
        count: nextCount,
        lockedUntil: Date.now() + PASSCODE_LOCKOUT_MS,
      });
      throw new Error(
        "Too many failed passcode attempts. Passcode sign-in is locked for 60 seconds. Please wait or sign in using Password or OTP."
      );
    }
    saveAttemptState(attemptKey, { count: nextCount, lockedUntil: null });
    throw new Error("Incorrect passcode. Please check your digits or sign in using Password or OTP.");
  }

  resetPasscodeLockout(attemptKey);
  if (attemptKey !== cleanIdentifier.toLowerCase()) {
    resetPasscodeLockout(cleanIdentifier);
  }

  // Transparently upgrade legacy non-PBKDF2 hashes upon successful verification
  let activePasscodeHash = account.passcodeHash;
  if (!String(activePasscodeHash).startsWith("pbkdf2$")) {
    activePasscodeHash = await hashPasscode(cleanPasscode);
  }

  if (
    account.profile?.status &&
    ["DEACTIVATED", "REJECTED", "PENDING"].includes(String(account.profile.status).toUpperCase())
  ) {
    if (String(account.profile.status).toUpperCase() === "DEACTIVATED") {
      removeTerminalPasscodeAccount(account.userId || cleanIdentifier);
      throw new Error("Your PRDS account has been deactivated. Contact an administrator for assistance.");
    }
    throw new Error("Your PRDS account is not yet active. Please sign in with Password or OTP.");
  }

  const targetUserId = account.userId || account.user?.id || "";
  let decryptedSession = null;
  let candidateSessions = [];
  let activeDek = null;
  let needsEnvelopeUpgrade = false;
  if (account.encryptedSession) {
    try {
      const unwrapped = await unwrapPasscodeSessionEnvelope(
        cleanPasscode,
        account.encryptedSession,
        {
          userId: targetUserId,
          passcodeHash: account.passcodeHash || "",
        }
      );
      if (unwrapped) {
        activeDek = unwrapped.dekKey || null;
        decryptedSession = unwrapped.session || null;
        candidateSessions =
          Array.isArray(unwrapped.candidates) && unwrapped.candidates.length > 0
            ? unwrapped.candidates
            : decryptedSession
              ? [decryptedSession]
              : [];
        needsEnvelopeUpgrade = Boolean(unwrapped.needsUpgrade);
      }
    } catch (unwrapErr) {
      console.warn("Unable to unwrap encrypted passcode session:", unwrapErr);
    }
  }

  if (targetUserId && (activeDek || decryptedSession)) {
    setUnlockedPasscodeRuntime(targetUserId, {
      dekKey: activeDek,
      session: decryptedSession,
    });
  }

  const now = new Date().toISOString();
  recordLoginTimestamp(now, account.user?.id);

  const updatedUser = account.user
    ? { ...account.user, last_sign_in_at: now }
    : { last_sign_in_at: now };

  let activeProfile = account.profile;
  let nextEncryptedSession = account.encryptedSession || null;
  let activeSession = decryptedSession;

  // Restore Supabase Auth session when online; never drop an online user into a zombie dashboard without a session
  if (isCurrentNetworkOnline()) {
    let onlineSession = null;
    let offlineNetworkFallback = false;

    try {
      for (const candidate of candidateSessions) {
        if (!candidate?.refresh_token) continue;
        const { data: refreshedData, error: refreshError } =
          await withShortAuthTimeout(
            supabaseAuth.auth.setSession({
              access_token: candidate.access_token || "",
              refresh_token: candidate.refresh_token,
            }),
            5000
          );

        if (!refreshError && refreshedData?.session?.access_token) {
          onlineSession = refreshedData.session;
          break;
        }
        if (refreshError && isConnectivityError(refreshError)) {
          offlineNetworkFallback = true;
          break;
        }
      }

      if (!onlineSession && !offlineNetworkFallback) {
        const { data: existingData } = await withShortAuthTimeout(
          supabaseAuth.auth.getSession(),
          4000
        ).catch(() => ({ data: { session: null } }));
        const existingSession = existingData?.session;
        if (
          existingSession?.access_token &&
          (!targetUserId || existingSession.user?.id === targetUserId)
        ) {
          onlineSession = existingSession;
        }
      }

      if (onlineSession) {
        activeSession = onlineSession;
        seedRestoredSession(activeSession);
        if (updatedUser?.id) {
          const { data: freshProfile } = await withShortAuthTimeout(
            supabaseAuth
              .from("profiles")
              .select("*")
              .eq("id", updatedUser.id)
              .maybeSingle(),
            4000
          );
          if (freshProfile) {
            if (String(freshProfile.status).toUpperCase() === "DEACTIVATED") {
              removeTerminalPasscodeAccount(updatedUser.id);
              clearUnlockedPasscodeRuntime(updatedUser.id);
              await signOutCurrentSession(supabaseAuth.auth);
              throw new Error("Your PRDS account has been deactivated. Contact an administrator for assistance.");
            }
            activeProfile = { ...activeProfile, ...freshProfile };
          }
        }

        const shouldCreateFreshEnvelope =
          needsEnvelopeUpgrade ||
          !activeDek ||
          !nextEncryptedSession?.publicSealJwk ||
          !nextEncryptedSession?.wrappedSealPrivateKey ||
          Boolean(nextEncryptedSession?.pendingUpdate) ||
          Boolean(nextEncryptedSession?.sealedUpdate);

        if (!shouldCreateFreshEnvelope && activeDek && nextEncryptedSession) {
          nextEncryptedSession =
            (await reencryptSessionWithDek(activeDek, nextEncryptedSession, onlineSession)) ||
            nextEncryptedSession;
        } else {
          const sealed = await encryptPasscodeSessionEnvelope(cleanPasscode, onlineSession);
          if (sealed) {
            activeDek = sealed.dekKey;
            nextEncryptedSession = sealed.envelope;
          }
        }

        if (targetUserId) {
          setUnlockedPasscodeRuntime(targetUserId, {
            dekKey: activeDek,
            session: onlineSession,
          });
        }
      } else if (!offlineNetworkFallback) {
        if (targetUserId) {
          clearUnlockedPasscodeRuntime(targetUserId);
        }
        throw new Error(
          "Your quick passcode's online session has expired or was signed out. Please sign in once using your Password or Gmail OTP to restore online access."
        );
      }
    } catch (sessionErr) {
      if (isConnectivityError(sessionErr)) {
        console.warn("Passcode session restore offline fallback:", sessionErr);
      } else {
        throw sessionErr;
      }
    }
  } else if (needsEnvelopeUpgrade && decryptedSession?.refresh_token) {
    const upgradedOffline = await encryptPasscodeSessionEnvelope(cleanPasscode, decryptedSession).catch(
      () => null
    );
    if (upgradedOffline) {
      activeDek = upgradedOffline.dekKey;
      nextEncryptedSession = upgradedOffline.envelope;
      if (targetUserId) {
        setUnlockedPasscodeRuntime(targetUserId, {
          dekKey: activeDek,
          session: decryptedSession,
        });
      }
    }
  }

  saveTerminalPasscodeAccount({
    user: updatedUser,
    profile: activeProfile,
    passcodeHash: activePasscodeHash,
    encryptedSession: nextEncryptedSession,
  });

  // Restore active user session locally with current login time
  saveUserSession(updatedUser, activeProfile);
  await recordAuthActivity("User Signed In", "Signed in with 6-digit terminal passcode.");
  if (!isCurrentNetworkOnline()) {
    await restoreSnapshotsFromSqlite(activeProfile?.facility_id, activeProfile?.role).catch(() => {});
  } else {
    // Hydrate L1 cache non-blockingly so dashboard boots immediately while sync refreshes live data.
    restoreSnapshotsFromSqlite(activeProfile?.facility_id, activeProfile?.role).catch(() => {});
  }

  return {
    user: updatedUser,
    profile: activeProfile,
    session: activeSession,
  };
};

export const setupUserPasscode = async ({ passcode, existingPasscodeHash = "" }) => {
  if (!passcode || !/^\d{6}$/.test(passcode)) {
    throw new Error("Passcode must be exactly 6 numeric digits.");
  }

  // 1. Verify that new passcode is different from previous passcode if one exists
  const currentAuthUser = await getCurrentAuthUser().catch(() => null);
  const currentHash =
    existingPasscodeHash ||
    currentAuthUser?.user_metadata?.passcode_hash ||
    getCachedUserSession()?.user?.user_metadata?.passcode_hash;

  if (currentHash) {
    const isDifferent = await isDifferentFromCurrentPasscode(passcode, currentHash);
    if (!isDifferent) {
      throw new Error("New passcode must be different from your current passcode.");
    }
  }

  // 2. Hash the 6-digit passcode
  const hashedPasscode = await hashPasscode(passcode);

  // 3. Update ONLY user_metadata in Supabase Auth (DO NOT TOUCH account password!)
  const { data: updateData, error: updateError } = await supabaseAuth.auth.updateUser({
    data: {
      has_passcode: true,
      passcode_hash: hashedPasscode,
      passcode_updated_at: new Date().toISOString(),
    },
  });

  if (updateError) {
    throw updateError;
  }

  // 4. Immediately persist to local session cache and terminal registry
  const cached = getCachedUserSession();
  const activeUser = updateData?.user || currentAuthUser || cached?.user;
  const currentProfile = cached?.profile || {};
  const updatedProfile = {
    ...currentProfile,
    has_passcode: true,
    passcode_hash: hashedPasscode,
    passcode_updated_at: new Date().toISOString(),
  };
  saveUserSession(activeUser, updatedProfile);

  const { data: sessionData } = await supabaseAuth.auth.getSession().catch(() => ({ data: { session: null } }));
  const activeSession = sessionData?.session || null;

  let sealedEnvelope = null;
  if (activeSession?.refresh_token) {
    const sealed = await encryptPasscodeSessionEnvelope(passcode, activeSession).catch(() => null);
    if (sealed) {
      sealedEnvelope = sealed.envelope;
      if (activeUser?.id) {
        setUnlockedPasscodeRuntime(activeUser.id, {
          dekKey: sealed.dekKey,
          session: activeSession,
        });
      }
    }
  }

  saveTerminalPasscodeAccount({
    user: activeUser,
    profile: updatedProfile,
    passcodeHash: hashedPasscode,
    encryptedSession: sealedEnvelope,
  });

  if (isCurrentNetworkOnline()) {
    const { error: statusRpcError } = await supabaseAuth.rpc("set_own_passcode_status", {
      p_has_passcode: true,
    });
    if (statusRpcError) {
      throw statusRpcError;
    }
  }

  await recordAuthActivity("Passcode Configured");
  return {
    success: true,
    has_passcode: true,
    passcode_hash: hashedPasscode,
    profile: updatedProfile,
    user: activeUser,
  };
};

export const removeUserPasscode = async () => {
  // 1. Clear passcode flag and hash in Supabase Auth user_metadata
  const { data: updateData, error: updateError } = await supabaseAuth.auth.updateUser({
    data: {
      has_passcode: false,
      passcode_hash: null,
      passcode_updated_at: null,
    },
  });

  if (updateError) {
    throw updateError;
  }

  // 2. Update local session cache and remove from terminal passcode registry
  const cached = getCachedUserSession();
  const activeUser = updateData?.user || cached?.user;
  const currentProfile = cached?.profile || {};
  const updatedProfile = {
    ...currentProfile,
    has_passcode: false,
    passcode_hash: null,
    passcode_updated_at: null,
  };
  saveUserSession(activeUser, updatedProfile);

  if (activeUser?.id) {
    clearUnlockedPasscodeRuntime(activeUser.id);
    removeTerminalPasscodeAccount(activeUser.id);
  }

  if (isCurrentNetworkOnline()) {
    const { error: statusRpcError } = await supabaseAuth.rpc("set_own_passcode_status", {
      p_has_passcode: false,
    });
    if (statusRpcError) {
      throw statusRpcError;
    }
  }

  await recordAuthActivity("Passcode Removed");
  return { success: true, has_passcode: false, profile: updatedProfile, user: activeUser };
};

export { restoreSupabaseSessionIfAvailable } from "./authSessionRestore.js";

export const getCurrentAuthUser = async () => {
  if (isCurrentNetworkOnline()) {
    try {
      const { data, error } = await supabaseAuth.auth.getUser();
      if (!error && data?.user) {
        const user = data.user;
        const lastLogin = getLastLoginTimestamp(user.id);
        if (lastLogin) {
          user.last_sign_in_at = lastLogin;
        }
        return user;
      }
    } catch (e) {
      console.warn("supabaseAuth.auth.getUser online error, falling back:", e?.message || e);
    }
  }

  // Fallback to locally cached user session or terminal passcode account
  const cached = getCachedUserSession();
  let user = cached?.user || null;
  if (!user && cached?.profile?.id) {
    const terminalAccount = getTerminalPasscodeAccount(cached.profile.id);
    user = terminalAccount?.user || null;
  }

  if (user) {
    const lastLogin = getLastLoginTimestamp(user.id);
    if (lastLogin) {
      user.last_sign_in_at = lastLogin;
    }
    return user;
  }

  throw new Error("Auth session missing!");
};

export const getUserIdentities = async () => {
  if (isCurrentNetworkOnline()) {
    try {
      const { data, error } = await supabaseAuth.auth.getUserIdentities();
      if (!error && data?.identities && data.identities.length > 0) {
        return data.identities;
      }
    } catch (e) {
      console.warn("supabaseAuth.auth.getUserIdentities online error, falling back:", e?.message || e);
    }
  }

  // Fallback to cached user identities
  const cached = getCachedUserSession();
  const cachedUser = cached?.user || null;
  const terminalAccount = cachedUser?.id ? getTerminalPasscodeAccount(cachedUser.id) : null;
  const sourceUser = cachedUser || terminalAccount?.user || null;

  if (sourceUser?.identities && Array.isArray(sourceUser.identities) && sourceUser.identities.length > 0) {
    return sourceUser.identities;
  }

  // Synthesize identities from cached user & profile metadata if available
  const identities = [];
  const profile = cached?.profile || terminalAccount?.profile || null;
  const primaryEmail = sourceUser?.email || profile?.email || terminalAccount?.email || "";
  const providers =
    sourceUser?.app_metadata?.providers ||
    (sourceUser?.app_metadata?.provider ? [sourceUser.app_metadata.provider] : []);

  // Check for Google identity
  const isGoogle =
    providers.includes("google") ||
    sourceUser?.app_metadata?.provider === "google" ||
    (primaryEmail && primaryEmail.toLowerCase().includes("@gmail.com"));

  if (isGoogle && primaryEmail) {
    identities.push({
      id: sourceUser?.id ? `google-${sourceUser.id}` : "google-identity",
      user_id: sourceUser?.id || "",
      provider: "google",
      email: primaryEmail,
      identity_data: {
        email: primaryEmail,
        email_verified: true,
      },
    });
  }

  return identities;
};

export const unlinkUserIdentity = async (identity) => {
  if (!isCurrentNetworkOnline()) {
    throw new Error("Cannot unlink login methods while offline. Please connect to the internet.");
  }
  const { data, error } = await supabaseAuth.auth.unlinkIdentity(identity);

  if (error) {
    throw error;
  }

  return data;
};

export const linkGoogleIdentity = async () => {
  if (!isCurrentNetworkOnline()) {
    throw new Error("Cannot link Google account while offline. Please connect to the internet.");
  }
  const { data, error } = await supabaseAuth.auth.linkIdentity({
    provider: "google",
    options: {
      redirectTo: `${window.location.origin}/profile-settings`,
    },
  });

  if (error) {
    throw error;
  }

  return data;
};

export const getAuthErrorMessage = (error) => {
  return getAuthErrorMessageFromUtils(error);
};

export const signInWithGoogle = async (redirectPath = "/") => {
  const returnPath = normalizeGoogleOAuthReturnPath(redirectPath);
  const isDesktop = isTauri();
  const { data, error } = await supabaseAuth.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: isDesktop
        ? "prds://auth/callback"
        : `${window.location.origin}${returnPath}`,
      skipBrowserRedirect: isDesktop,
      queryParams: { prompt: "select_account" },
    },
  });

  if (error) {
    throw error;
  }

  if (isDesktop) {
    if (!data?.url) {
      throw new Error("Google sign-in did not return an authorization URL.");
    }

    localStorage.setItem(GOOGLE_OAUTH_RETURN_PATH_KEY, returnPath);
    try {
      await openUrl(data.url);
    } catch (openError) {
      localStorage.removeItem(GOOGLE_OAUTH_RETURN_PATH_KEY);
      throw openError;
    }
  }

  return data;
};

export const signOutOtherSessions = async () => {
  const { error } = await supabaseAuth.auth.signOut({ scope: "others" });

  if (error) {
    throw error;
  }

  await recordAuthActivity("User Signed Out", "Signed out other active sessions.");
  return { success: true };
};

// LOGOUT
export const logoutUser = async () => {
  // Snapshot and seal the latest active refresh_token into any terminal passcode account
  // BEFORE local Supabase auth storage is cleared, so subsequent Log In with PIN has the fresh token.
  try {
    const [{ data: sessionData }, cached] = await Promise.all([
      supabaseAuth.auth.getSession().catch(() => ({ data: { session: null } })),
      Promise.resolve(getCachedUserSession()),
    ]);
    const liveSession = sessionData?.session;
    const activeUser = liveSession?.user || cached?.user;
    if (liveSession?.refresh_token && activeUser?.id) {
      await syncTerminalPasscodeFromAuth(
        { user: activeUser, session: liveSession },
        cached?.profile || null
      );
    }
  } catch (syncErr) {
    console.warn("Failed to flush passcode session before sign out:", syncErr);
  }

  await recordAuthActivity("User Signed Out");
  clearRestoredSession();
  clearUnlockedPasscodeRuntime();
  await clearUserSession();
  await signOutCurrentSession(supabaseAuth.auth);
};
