import { createClient } from "@supabase/supabase-js";

import { getCachedUserSession } from "../database/snapshotStore.js";
import { isCurrentNetworkOnline } from "../sync/networkStatus.js";
import { createAuthenticatedFetch } from "./supabaseFetchGuard.js";

const runtimeEnv =
  typeof import.meta !== "undefined" && import.meta.env
    ? import.meta.env
    : typeof globalThis !== "undefined" && globalThis.process?.env
      ? globalThis.process.env
      : {};

const isViteBuildEnv = typeof import.meta !== "undefined" && Boolean(import.meta.env);

const supabaseUrl =
  runtimeEnv.VITE_SUPABASE_URL || (isViteBuildEnv ? "" : "https://test.supabase.local");
const supabaseAnonKey =
  runtimeEnv.VITE_SUPABASE_ANON_KEY || (isViteBuildEnv ? "" : "test-anon-key");

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in environment configuration."
  );
}

const defaultFetch = (...args) => fetch(...args);

let sessionRestorer = null;

export function registerSessionRestorer(fn) {
  sessionRestorer = typeof fn === "function" ? fn : null;
}

const authAwareFetch = createAuthenticatedFetch({
  fetchImpl: defaultFetch,
  getCachedSession: getCachedUserSession,
  isOnline: isCurrentNetworkOnline,
  anonKey: supabaseAnonKey,
  restoreSession: async () => {
    if (typeof sessionRestorer === "function") {
      return sessionRestorer();
    }
    return null;
  },
});

export const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey,
  {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: true,
      autoRefreshToken: true,
      persistSession: true,
    },
    global: {
      fetch: authAwareFetch,
    },
  }
);

export const supabaseAuth = supabase;
