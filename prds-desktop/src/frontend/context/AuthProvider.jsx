import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { supabaseAuth } from "@backend/client/supabase";
import {
  getSupabaseProfile,
  getProfileById,
} from "@backend/services/auth/profileService";
import {
  clearRestoredSession,
  restoreSupabaseSessionIfAvailable,
  seedRestoredSession,
} from "@backend/services/auth/authSessionRestore";
import { syncTerminalPasscodeFromAuth } from "@backend/services/auth/passcodeSessionSync";
import { logoutUser } from "@backend/services/auth/authService";
import { AuthContext } from "./AuthContext";
import {
  getCachedUserSession,
  saveUserSession,
  clearUserSession,
  removeTerminalPasscodeAccount,
  recordLoginTimestamp,
} from "@backend/database/snapshotStore";
import {
  isCurrentNetworkOnline,
  subscribeNetworkStatus,
} from "@backend/sync/networkStatus";
import {
  getPendingMutations,
  refreshPendingCount,
} from "@backend/sync/outboxQueue";

export const AuthProvider = ({ children }) => {
  // Read instant persistent snapshot once on mount for 0ms offline boot
  const [initialCached] = useState(() => getCachedUserSession());
  const [supabaseUser, setSupabaseUser] = useState(initialCached.user);
  const [profile, setProfile] = useState(initialCached.profile);
  const [profileError] = useState(null);
  // Never show loading screen on boot if we already have a cached user session
  const [loading] = useState(false);
  const isExplicitSignOutRef = useRef(false);

  useEffect(() => {
    let isMounted = true;

    const loadSupabaseProfile = async (session) => {
      const currentSupabaseUser = session?.user ?? null;

      if (!currentSupabaseUser) {
        // Only clear state if we don't have an offline cached session
        const currentCached = getCachedUserSession();
        if (!currentCached.user) {
          if (isMounted) {
            setSupabaseUser(null);
            setProfile(null);
          }
        }
        return;
      }

      if (isMounted) {
        setSupabaseUser(currentSupabaseUser);
      }

      // Fast background revalidation (never blocks UI)
      try {
        if (isCurrentNetworkOnline()) {
          // Timeout after 2.5s so slow connections never hang
          const profilePromise = getSupabaseProfile(currentSupabaseUser);
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Profile timeout")), 2500)
          );

          const userProfile = await Promise.race([profilePromise, timeoutPromise]);
          if (isMounted && userProfile) {
            if (String(userProfile.status || "").toUpperCase() === "DEACTIVATED") {
              removeTerminalPasscodeAccount(currentSupabaseUser.id);
              await clearUserSession();
              await supabaseAuth.auth.signOut({ scope: "local" }).catch(() => {});
              if (isMounted) {
                setSupabaseUser(null);
                setProfile(null);
              }
              return;
            }
            if (currentSupabaseUser?.user_metadata?.has_passcode !== undefined) {
              userProfile.has_passcode = Boolean(currentSupabaseUser.user_metadata.has_passcode);
            }
            if (currentSupabaseUser?.user_metadata?.passcode_hash) {
              userProfile.passcode_hash = currentSupabaseUser.user_metadata.passcode_hash;
            }
            setProfile(userProfile);
            saveUserSession(currentSupabaseUser, userProfile);
            refreshPendingCount().catch(() => {});

            syncTerminalPasscodeFromAuth(
              { user: currentSupabaseUser, session },
              userProfile
            ).catch(() => {});
          }
        }
      } catch (error) {
        // Silently preserve cached profile
        console.warn("Retaining offline cached profile:", error?.message || error);
      }
    };

    // Fast check: race getSession with a 1.5s timeout
    const checkSession = async () => {
      try {
        const sessionPromise = supabaseAuth.auth.getSession();
        const timeoutPromise = new Promise((resolve) =>
          setTimeout(() => resolve({ data: { session: null } }), 1500)
        );

        const { data } = await Promise.race([sessionPromise, timeoutPromise]);
        if (isMounted && data?.session) {
          seedRestoredSession(data.session);
          syncTerminalPasscodeFromAuth({
            user: data.session.user,
            session: data.session,
          }).catch(() => {});
          loadSupabaseProfile(data.session);
        } else if (isMounted && isCurrentNetworkOnline() && getCachedUserSession().user) {
          // If startup getSession() timed out or opened from an offline passcode boot,
          // restore the session quietly in the background without blocking first render.
          const restored = await restoreSupabaseSessionIfAvailable().catch(() => null);
          if (isMounted && restored?.user) {
            loadSupabaseProfile(restored);
          }
        }
      } catch (err) {
        console.warn("Session check offline fallback:", err);
      }
    };

    checkSession();

    const unsubNetwork = subscribeNetworkStatus((online) => {
      if (!online || !isMounted) return;
      const currentCached = getCachedUserSession();
      if (currentCached.user) {
        restoreSupabaseSessionIfAvailable()
          .then((restored) => {
            if (isMounted && restored?.user) {
              loadSupabaseProfile(restored);
            }
          })
          .catch(() => {});
      }
    });

    const {
      data: { subscription },
    } = supabaseAuth.auth.onAuthStateChange(async (event, session) => {
      if (event === "SIGNED_OUT") {
        // If offline or involuntary token-refresh failure while offline/queued work exists,
        // retain cached snapshots & user session rather than erasing local work.
        if (!isCurrentNetworkOnline()) {
          const currentCached = getCachedUserSession();
          if (currentCached.user || currentCached.profile) {
            console.warn("Retaining offline session during network disconnection");
            return;
          }
        }
        if (!isExplicitSignOutRef.current) {
          const pending = await getPendingMutations().catch(() => []);
          if (Array.isArray(pending) && pending.length > 0) {
            console.warn("Retaining local session on background SIGNED_OUT because outbox has pending work.");
            return;
          }
        }
        clearRestoredSession();
        clearUserSession().catch((error) => {
          console.warn("Failed to clear signed-out user data:", error);
        });
        if (isMounted) {
          setSupabaseUser(null);
          setProfile(null);
        }
        return;
      }

      if (session) {
        seedRestoredSession(session);
        if (event === "SIGNED_IN") {
          const now = new Date().toISOString();
          recordLoginTimestamp(now, session.user?.id);
          if (session.user) {
            session.user.last_sign_in_at = now;
          }
        }
        syncTerminalPasscodeFromAuth({ user: session.user, session }).catch(() => {});
        loadSupabaseProfile(session);
      }
    });

    return () => {
      isMounted = false;
      unsubNetwork();
      subscription.unsubscribe();
    };
  }, []);

  const refreshProfile = useCallback(async (overrides = null) => {
    if (!supabaseUser?.id) {
      if (overrides) {
        setProfile((prev) => {
          const next = { ...(prev || {}), ...overrides };
          saveUserSession(supabaseUser, next);
          return next;
        });
      }
      return profile;
    }

    try {
      if (isCurrentNetworkOnline()) {
        const updatedProfile = await getProfileById(supabaseUser.id);
        if (updatedProfile) {
          if (supabaseUser?.user_metadata?.has_passcode !== undefined) {
            updatedProfile.has_passcode = Boolean(supabaseUser.user_metadata.has_passcode);
          }
          if (supabaseUser?.user_metadata?.passcode_hash) {
            updatedProfile.passcode_hash = supabaseUser.user_metadata.passcode_hash;
          }
          const merged = overrides ? { ...updatedProfile, ...overrides } : updatedProfile;
          setProfile(merged);
          saveUserSession(supabaseUser, merged);
          return merged;
        }
      }
    } catch (err) {
      console.warn("Failed to refresh profile online:", err);
    }

    if (overrides) {
      setProfile((prev) => {
        const merged = { ...(prev || {}), ...overrides };
        saveUserSession(supabaseUser, merged);
        return merged;
      });
      return { ...profile, ...overrides };
    }

    return profile;
  }, [supabaseUser, profile]);

  const loginWithOfflineSession = useCallback(({ user, profile: newProfile }) => {
    if (user) {
      setSupabaseUser(user);
    }
    if (newProfile) {
      setProfile(newProfile);
    }
    saveUserSession(user || supabaseUser, newProfile || profile);
    refreshPendingCount().catch(() => {});
  }, [supabaseUser, profile]);

  const signOut = useCallback(async () => {
    isExplicitSignOutRef.current = true;
    try {
      // Clear persisted local session before React auth state flips so ProtectedRoutes
      // never keeps the workspace mounted with profile === null.
      await logoutUser();
    } catch (err) {
      await clearUserSession();
      setSupabaseUser(null);
      setProfile(null);
      refreshPendingCount().catch(() => {});
      isExplicitSignOutRef.current = false;
      throw err;
    }
    setSupabaseUser(null);
    setProfile(null);
    refreshPendingCount().catch(() => {});
    isExplicitSignOutRef.current = false;
  }, []);

  const value = useMemo(
    () => ({
      supabaseUser,
      profile,
      profileError,
      loading,
      isAuthenticated: Boolean(supabaseUser || profile),
      isProfileApproved: (profile?.status ?? initialCached.profile?.status) === "ACTIVE",
      loginWithOfflineSession,
      refreshProfile,
      signOut,
    }),
    [
      supabaseUser,
      profile,
      profileError,
      loading,
      initialCached.profile?.status,
      loginWithOfflineSession,
      refreshProfile,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
