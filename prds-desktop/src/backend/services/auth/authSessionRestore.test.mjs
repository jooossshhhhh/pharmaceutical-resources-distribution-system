import assert from "node:assert/strict";
import test from "node:test";
import {
  clearRestoredSession,
  restoreSupabaseSessionIfAvailable,
  seedRestoredSession,
} from "./authSessionRestore.js";
import { syncTerminalPasscodeFromAuth } from "./passcodeSessionSync.js";
import { setNetworkOnlineState } from "../../sync/networkStatus.js";
import { supabaseAuth } from "../../client/supabase.js";
import {
  clearUnlockedPasscodeRuntime,
  encryptPasscodeSessionEnvelope,
  hashPasscode,
  setUnlockedPasscodeRuntime,
  unwrapPasscodeSessionEnvelope,
} from "../../../shared/utils/passcodeUtils.js";

test("restoreSupabaseSessionIfAvailable returns null when network is offline", async () => {
  setNetworkOnlineState(false);
  try {
    const session = await restoreSupabaseSessionIfAvailable();
    assert.equal(session, null);
  } finally {
    setNetworkOnlineState(true);
  }
});

test("restoreSupabaseSessionIfAvailable recovers session from unlocked runtime & re-encrypts rotated tokens", async () => {
  setNetworkOnlineState(true);
  const originalStorage = globalThis.localStorage;
  const stored = new Map();

  const mockUser = { id: "user-offline-1", email: "nurse@example.com" };
  const initialSession = {
    access_token: "old-stale-token",
    refresh_token: "valid-offline-refresh-token",
    expires_at: 1000,
  };
  const sealed = await encryptPasscodeSessionEnvelope("482910", initialSession);

  const mockAccount = {
    userId: "user-offline-1",
    email: "nurse@example.com",
    passcodeHash: "hash123",
    encryptedSession: sealed.envelope,
    user: mockUser,
  };

  stored.set("prds_desktop_user_session", JSON.stringify(mockUser));
  stored.set("prds_terminal_passcodes", JSON.stringify([mockAccount]));
  setUnlockedPasscodeRuntime("user-offline-1", {
    dekKey: sealed.dekKey,
    session: initialSession,
  });

  let setSessionCalledWith = null;
  const originalGetSession = supabaseAuth.auth.getSession;
  const originalSetSession = supabaseAuth.auth.setSession;

  try {
    globalThis.localStorage = {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, value),
      removeItem: (key) => stored.delete(key),
      get length() { return stored.size; },
      key: (index) => [...stored.keys()][index] || null,
    };

    // Mock supabase auth: no current session in memory
    supabaseAuth.auth.getSession = async () => ({ data: { session: null }, error: null });
    supabaseAuth.auth.setSession = async (creds) => {
      setSessionCalledWith = creds;
      return {
        data: {
          session: {
            access_token: "fresh-new-jwt",
            refresh_token: "new-refresh-token-456",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: mockUser,
          },
        },
        error: null,
      };
    };

    const session = await restoreSupabaseSessionIfAvailable();
    assert.ok(session);
    assert.equal(session.access_token, "fresh-new-jwt");
    assert.deepEqual(setSessionCalledWith, {
      access_token: "old-stale-token",
      refresh_token: "valid-offline-refresh-token",
    });

    // Check that terminal account has ZERO plaintext session & re-encrypted envelope contains rotated token
    const rawPasscodesJson = stored.get("prds_terminal_passcodes");
    assert.equal(rawPasscodesJson.includes("new-refresh-token-456"), false);
    assert.equal(rawPasscodesJson.includes("fresh-new-jwt"), false);
    const updatedAccounts = JSON.parse(rawPasscodesJson);
    assert.equal(updatedAccounts[0].session, undefined);
    const unwrapped = await unwrapPasscodeSessionEnvelope("482910", updatedAccounts[0].encryptedSession);
    assert.equal(unwrapped.session.access_token, "fresh-new-jwt");
    assert.equal(unwrapped.session.refresh_token, "new-refresh-token-456");
  } finally {
    clearRestoredSession();
    clearUnlockedPasscodeRuntime("user-offline-1");
    globalThis.localStorage = originalStorage;
    supabaseAuth.auth.getSession = originalGetSession;
    supabaseAuth.auth.setSession = originalSetSession;
  }
});

test("restoreSupabaseSessionIfAvailable shares a single in-flight restore across concurrent Promise.all queries", async () => {
  setNetworkOnlineState(true);
  clearRestoredSession();

  const originalStorage = globalThis.localStorage;
  const originalGetSession = supabaseAuth.auth.getSession;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-concurrent-1", email: "pharma@example.com" })],
  ]);

  let getSessionCalls = 0;

  try {
    globalThis.localStorage = {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: (key) => stored.delete(key),
      get length() { return stored.size; },
      key: (index) => [...stored.keys()][index] || null,
    };

    supabaseAuth.auth.getSession = async () => {
      getSessionCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 35));
      return {
        data: {
          session: {
            access_token: "concurrent-valid-jwt",
            refresh_token: "concurrent-refresh-token",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: { id: "user-concurrent-1", email: "pharma@example.com" },
          },
        },
        error: null,
      };
    };

    // Simulate DashboardModule firing 11 concurrent queries via Promise.all right after login
    const results = await Promise.all(
      Array.from({ length: 11 }, () => restoreSupabaseSessionIfAvailable())
    );

    assert.equal(getSessionCalls, 1);
    for (const session of results) {
      assert.ok(session, "concurrent callers must await the in-flight restore instead of receiving null");
      assert.equal(session.access_token, "concurrent-valid-jwt");
    }
  } finally {
    clearRestoredSession();
    globalThis.localStorage = originalStorage;
    supabaseAuth.auth.getSession = originalGetSession;
  }
});

test("seedRestoredSession and clearRestoredSession isolate user switches cleanly", async () => {
  setNetworkOnlineState(true);
  clearRestoredSession();

  const originalStorage = globalThis.localStorage;
  const originalGetSession = supabaseAuth.auth.getSession;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-a", email: "a@example.com" })],
  ]);

  let getSessionCalls = 0;

  try {
    globalThis.localStorage = {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: (key) => stored.delete(key),
      get length() { return stored.size; },
      key: (index) => [...stored.keys()][index] || null,
    };

    supabaseAuth.auth.getSession = async () => {
      getSessionCalls += 1;
      return { data: { session: null }, error: null };
    };

    seedRestoredSession({
      access_token: "seeded-user-a-token",
      refresh_token: "seeded-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "user-a", email: "a@example.com" },
    });

    const userASession = await restoreSupabaseSessionIfAvailable();
    assert.equal(userASession?.access_token, "seeded-user-a-token");
    assert.equal(getSessionCalls, 0);

    // Switch cached user to user-b -> user-a's seeded session must not be returned
    stored.set("prds_desktop_user_session", JSON.stringify({ id: "user-b", email: "b@example.com" }));
    const userBSession = await restoreSupabaseSessionIfAvailable();
    assert.equal(userBSession, null);
    assert.equal(getSessionCalls, 1);

    clearRestoredSession();
    stored.set("prds_desktop_user_session", JSON.stringify({ id: "user-a", email: "a@example.com" }));
    const afterClear = await restoreSupabaseSessionIfAvailable();
    assert.equal(afterClear, null);
    assert.equal(getSessionCalls, 2);
  } finally {
    clearRestoredSession();
    globalThis.localStorage = originalStorage;
    supabaseAuth.auth.getSession = originalGetSession;
  }
});

test("syncTerminalPasscodeFromAuth seals fresh password/OTP session so later PIN unlock gets the rotated refresh token", async () => {
  const originalStorage = globalThis.localStorage;
  const stored = new Map();

  try {
    globalThis.localStorage = {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: (key) => stored.delete(key),
      get length() { return stored.size; },
      key: (index) => [...stored.keys()][index] || null,
    };

    const passcodeHash = await hashPasscode("482910");
    const mockUser = {
      id: "user-sync-1",
      email: "joshlroa27@gmail.com",
      user_metadata: {
        has_passcode: true,
        passcode_hash: passcodeHash,
      },
    };
    const initialSealed = await encryptPasscodeSessionEnvelope("482910", {
      access_token: "old-jwt",
      refresh_token: "dead-old-refresh-token",
      expires_at: 1000,
    });

    stored.set(
      "prds_terminal_passcodes",
      JSON.stringify([
        {
          userId: "user-sync-1",
          email: "joshlroa27@gmail.com",
          passcodeHash,
          user: mockUser,
          profile: { id: "user-sync-1", status: "ACTIVE", role: "PHARMA_II" },
          encryptedSession: initialSealed.envelope,
        },
      ])
    );

    // No runtime dekKey in memory (simulating Password/OTP/Google OAuth sign-in after restart)
    clearUnlockedPasscodeRuntime("user-sync-1");

    const updatedAccount = await syncTerminalPasscodeFromAuth({
      user: mockUser,
      session: {
        access_token: "fresh-password-jwt",
        refresh_token: "fresh-password-refresh-token",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: mockUser,
      },
    });

    assert.ok(updatedAccount?.encryptedSession);
    const rawJson = stored.get("prds_terminal_passcodes");
    assert.equal(rawJson.includes("fresh-password-refresh-token"), false);

    // Next Log In with PIN unwraps the fresh refresh token rather than the dead old one
    const unwrapped = await unwrapPasscodeSessionEnvelope("482910", updatedAccount.encryptedSession, {
      userId: "user-sync-1",
      passcodeHash,
    });
    assert.equal(unwrapped?.session?.refresh_token, "fresh-password-refresh-token");
    assert.equal(unwrapped?.session?.access_token, "fresh-password-jwt");
  } finally {
    clearUnlockedPasscodeRuntime("user-sync-1");
    globalThis.localStorage = originalStorage;
  }
});

