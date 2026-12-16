import {
  getTerminalPasscodeAccount,
  removeTerminalPasscodeAccount,
  saveTerminalPasscodeAccount,
} from "../../database/snapshotStore.js";
import {
  clearUnlockedPasscodeRuntime,
  getUnlockedPasscodeRuntime,
  sealSessionForTerminalEnvelope,
  setUnlockedPasscodeRuntime,
} from "../../../shared/utils/passcodeUtils.js";

const passcodeSyncQueues = new Map();

async function runSyncTerminalPasscode(data, profileOverride = null) {
  const user = data?.user || data?.session?.user || null;
  if (!user?.id) {
    return null;
  }

  try {
    const identifier = user.email || user.phone || user.id;
    const existing =
      getTerminalPasscodeAccount(identifier) || getTerminalPasscodeAccount(user.id);

    if (user?.user_metadata?.has_passcode === false) {
      if (existing) {
        removeTerminalPasscodeAccount(user.id);
      }
      clearUnlockedPasscodeRuntime(user.id);
      return null;
    }

    const passcodeHash =
      user?.user_metadata?.passcode_hash ||
      profileOverride?.passcode_hash ||
      existing?.passcodeHash ||
      "";
    const hasPasscode =
      user?.user_metadata?.has_passcode !== undefined
        ? Boolean(user.user_metadata.has_passcode)
        : Boolean(passcodeHash);

    if (!hasPasscode || !passcodeHash) {
      return null;
    }

    const session = data?.session || null;
    const runtime = getUnlockedPasscodeRuntime(user.id);
    let nextEncryptedSession;

    if (session?.refresh_token) {
      nextEncryptedSession = await sealSessionForTerminalEnvelope({
        userId: user.id,
        passcodeHash,
        dekKey: runtime?.dekKey || null,
        existingEnvelope: existing?.encryptedSession || null,
        session,
      });

      if (runtime?.dekKey) {
        setUnlockedPasscodeRuntime(user.id, {
          dekKey: runtime.dekKey,
          session,
        });
      }
    }

    // Re-read existing profile in case another call resolved profile while sealing
    const latestExisting =
      getTerminalPasscodeAccount(identifier) || getTerminalPasscodeAccount(user.id);

    saveTerminalPasscodeAccount({
      user,
      profile: profileOverride || latestExisting?.profile || existing?.profile || null,
      passcodeHash,
      ...(nextEncryptedSession !== undefined
        ? { encryptedSession: nextEncryptedSession }
        : {}),
    });

    return getTerminalPasscodeAccount(user.id);
  } catch (err) {
    console.warn("Failed to auto-register terminal passcode from auth:", err);
    return null;
  }
}

/**
 * Serializes terminal passcode metadata and encrypted session sealing per user
 * so concurrent auth events never clobber a newer sealed refresh token.
 */
export function syncTerminalPasscodeFromAuth(data, profileOverride = null) {
  const userId = data?.user?.id || data?.session?.user?.id;
  if (!userId) {
    return Promise.resolve(null);
  }

  const prior = passcodeSyncQueues.get(userId) || Promise.resolve();
  const next = prior
    .catch(() => null)
    .then(() => runSyncTerminalPasscode(data, profileOverride));

  passcodeSyncQueues.set(userId, next);
  next.finally(() => {
    if (passcodeSyncQueues.get(userId) === next) {
      passcodeSyncQueues.delete(userId);
    }
  });

  return next;
}

