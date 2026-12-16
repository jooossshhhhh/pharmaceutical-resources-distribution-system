/**
 * PRDS Local Snapshot Store
 * Caches user session, profiles, and data snapshots locally in SQLite and localStorage.
 * Ensures instant startup, persistent offline sessions, and full offline operations.
 */

import { getSqliteDb, initSqliteSchema, isTauriEnvironment } from "./sqliteClient.js";
import { compileDashboardSnapshot } from "../../shared/utils/dashboardUtils.js";
import { clearUnlockedPasscodeRuntime } from "../../shared/utils/passcodeUtils.js";

const STORAGE_KEYS = {
  USER_SESSION: "prds_desktop_user_session",
  USER_PROFILE: "prds_desktop_user_profile",
  DASHBOARD: "prds_snapshot_dashboard",
  INVENTORY: "prds_snapshot_inventory",
  THRESHOLDS: "prds_snapshot_thresholds",
  FACILITIES: "prds_snapshot_facilities",
  MEDICINES: "prds_snapshot_medicines",
  SUPPLIERS: "prds_snapshot_suppliers",
  PATIENTS: "prds_snapshot_patients",
  DISPENSING: "prds_snapshot_dispensing",
  REQUESTS: "prds_snapshot_requests",
  TRANSFERS: "prds_snapshot_transfers",
  STOCK_RETURNS: "prds_snapshot_stock_returns",
  DISPENSING_SUMMARY: "prds_snapshot_dispensing_summary",
  FORECASTING: "prds_snapshot_forecasting",
  ACTIVITY_LOGS: "prds_snapshot_activity_logs",
  NOTIFICATIONS: "prds_snapshot_notifications",
  USERS: "prds_snapshot_users",
  OTHER_PROGRAMS: "prds_snapshot_other_programs",
  DEFICIT_AUDITS: "prds_snapshot_deficit_audits",
  STOCK_RECONCILIATIONS: "prds_snapshot_stock_reconciliations",
  LAST_SYNC_TIME: "prds_last_sync_timestamp",
  TERMINAL_PASSCODES: "prds_terminal_passcodes",
  LAST_LOGIN_AT: "prds_desktop_last_login_at",
};

const MEDICINE_CATALOG_VERSION_KEY = "prds_medicine_catalog_version";
const MEDICINE_CATALOG_VERSION = "cho-2026-09-20";
const SNAPSHOT_LIFECYCLE_VERSION_KEY = "prds_snapshot_lifecycle_version";
const SNAPSHOT_LIFECYCLE_VERSION = "per-session-cache-2026-10-17-operational-reset";
let snapshotRevision = 0;
const memorySnapshotCache = new Map();
let lastObservedSnapshotStorage = null;

function ensureSnapshotCacheFresh() {
  const current = typeof localStorage !== "undefined" ? localStorage : null;
  if (current !== lastObservedSnapshotStorage) {
    lastObservedSnapshotStorage = current;
    memorySnapshotCache.clear();
  }
}

export const getSnapshotRevision = () => snapshotRevision;

export function recordLoginTimestamp(timestamp = new Date().toISOString(), userId = "") {
  try {
    localStorage.setItem(STORAGE_KEYS.LAST_LOGIN_AT, timestamp);
    if (userId) {
      localStorage.setItem(`${STORAGE_KEYS.LAST_LOGIN_AT}_${userId}`, timestamp);
    }
    if (isTauriEnvironment()) {
      getSqliteDb()
        .then((db) =>
          db.execute(
            "INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)",
            [userId ? `last_login_at_${userId}` : "last_login_at", timestamp]
          )
        )
        .catch(() => {});
    }
  } catch {
    // localStorage / SQLite timestamp persistence failed — ignore.
  }
}

export function getLastLoginTimestamp(userId = "") {
  try {
    if (userId) {
      const userSpecific = localStorage.getItem(`${STORAGE_KEYS.LAST_LOGIN_AT}_${userId}`);
      if (userSpecific) return userSpecific;
    }
    return localStorage.getItem(STORAGE_KEYS.LAST_LOGIN_AT) || null;
  } catch {
    return null;
  }
}

function invalidateRetiredMedicineSnapshots() {
  if (
    typeof localStorage === "undefined" ||
    localStorage.getItem(MEDICINE_CATALOG_VERSION_KEY) === MEDICINE_CATALOG_VERSION
  ) {
    return;
  }

  [
    STORAGE_KEYS.DASHBOARD,
    STORAGE_KEYS.INVENTORY,
    STORAGE_KEYS.MEDICINES,
    STORAGE_KEYS.DISPENSING,
    STORAGE_KEYS.REQUESTS,
    STORAGE_KEYS.TRANSFERS,
    STORAGE_KEYS.DISPENSING_SUMMARY,
    STORAGE_KEYS.FORECASTING,
    STORAGE_KEYS.ACTIVITY_LOGS,
    STORAGE_KEYS.NOTIFICATIONS,
    STORAGE_KEYS.LAST_SYNC_TIME,
  ].forEach((key) => localStorage.removeItem(key));

  localStorage.setItem(MEDICINE_CATALOG_VERSION_KEY, MEDICINE_CATALOG_VERSION);
}

invalidateRetiredMedicineSnapshots();

function invalidateLegacySharedSnapshots() {
  if (
    typeof localStorage === "undefined" ||
    localStorage.getItem(SNAPSHOT_LIFECYCLE_VERSION_KEY) === SNAPSHOT_LIFECYCLE_VERSION
  ) {
    return;
  }

  Object.values(STORAGE_KEYS)
    .filter(
      (key) =>
        key !== STORAGE_KEYS.USER_SESSION &&
        key !== STORAGE_KEYS.USER_PROFILE &&
        key !== STORAGE_KEYS.TERMINAL_PASSCODES
    )
    .forEach((key) => localStorage.removeItem(key));

  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && key.startsWith("prds_watermark_")) {
      localStorage.removeItem(key);
    }
  }

  localStorage.setItem(SNAPSHOT_LIFECYCLE_VERSION_KEY, SNAPSHOT_LIFECYCLE_VERSION);
}

invalidateLegacySharedSnapshots();

// --- Session & Profile Persistence ---

// Serialize SQLite sync_metadata mutations per key so concurrent unawaited writes
// (e.g. saveUserSession followed quickly by clearUserSession or saveTerminalPasscodeAccount
// followed by removeTerminalPasscodeAccount) always settle in call order.
let metadataWriteChain = Promise.resolve();
function enqueueSqliteMetadataWrite(task) {
  metadataWriteChain = metadataWriteChain
    .catch(() => {})
    .then(async () => {
      await initSqliteSchema();
      const db = await getSqliteDb();
      return task(db);
    })
    .catch((err) => console.warn("SQLite sync_metadata operation warning:", err));
  return metadataWriteChain;
}

export function saveUserSession(supabaseUser, profile) {
  try {
    if (supabaseUser) {
      const userLoginTime = getLastLoginTimestamp(supabaseUser.id);
      if (userLoginTime) {
        supabaseUser.last_sign_in_at = userLoginTime;
      }
      localStorage.setItem(STORAGE_KEYS.USER_SESSION, JSON.stringify(supabaseUser));
    }
    if (profile) {
      localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(profile));
    }

    const passcodeHash =
      supabaseUser?.user_metadata?.passcode_hash || profile?.passcode_hash;
    if (supabaseUser?.id && passcodeHash) {
      saveTerminalPasscodeAccount({
        user: supabaseUser,
        profile,
        passcodeHash,
      });
    }

    // Also persist to SQLite if running in Tauri
    if (isTauriEnvironment()) {
      enqueueSqliteMetadataWrite(async (db) => {
        if (supabaseUser) {
          await db.execute(
            "INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)",
            ["cached_user", JSON.stringify(supabaseUser)]
          );
        }
        if (profile) {
          await db.execute(
            "INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)",
            ["cached_profile", JSON.stringify(profile)]
          );
        }
      });
    }
  } catch (err) {
    console.warn("Failed to persist user session locally:", err);
  }
}

/**
 * Scan for Supabase session stored in localStorage (e.g. sb-<ref>-auth-token)
 */
function findSupabaseStoredAuth() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.user) {
            return parsed.user;
          }
        }
      }
    }
  } catch {
    // Ignore storage parse issues
  }
  return null;
}

export function getCachedUserSession() {
  try {
    let rawUser = localStorage.getItem(STORAGE_KEYS.USER_SESSION);
    let rawProfile = localStorage.getItem(STORAGE_KEYS.USER_PROFILE);

    let user = rawUser ? JSON.parse(rawUser) : null;
    let profile = rawProfile ? JSON.parse(rawProfile) : null;

    // Fallback: recover user from Supabase's internal auth token storage if missing
    if (!user) {
      const recoveredUser = findSupabaseStoredAuth();
      if (recoveredUser) {
        user = recoveredUser;
        localStorage.setItem(STORAGE_KEYS.USER_SESSION, JSON.stringify(user));
      }
    }

    if (!user || profile?.id !== user.id) {
      profile = null;
    }

    return { user, profile };
  } catch (err) {
    console.warn("Failed to read cached user session:", err);
    return { user: null, profile: null };
  }
}

export async function clearUserSession() {
  snapshotRevision += 1;
  memorySnapshotCache.clear();
  clearUnlockedPasscodeRuntime();
  try {
    Object.values(STORAGE_KEYS)
      .filter((key) => key !== STORAGE_KEYS.TERMINAL_PASSCODES)
      .forEach((key) => localStorage.removeItem(key));

    // Clear active Supabase auth token keys and sync watermarks from localStorage
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        ((key.startsWith("sb-") && key.endsWith("-auth-token")) ||
          key.startsWith("prds_watermark_"))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));

  } catch (err) {
    console.warn("Failed to clear cached user session:", err);
  }

  if (isTauriEnvironment()) {
    try {
      await enqueueSqliteMetadataWrite(async (db) => {
        // Clear user credentials and delta watermarks so the next login reconciles full snapshots cleanly
        await db.execute("DELETE FROM sync_metadata WHERE key IN ('cached_user', 'cached_profile') OR key LIKE 'watermark_%'");
      });
    } catch (err) {
      console.warn("SQLite user snapshot clear error:", err);
    }
  }
}

/**
 * Re-populates localStorage cache from SQLite database tables upon offline session restore.
 */
export async function restoreSnapshotsFromSqlite(facilityId = null, role = null) {
  if (!isTauriEnvironment()) return false;
  try {
    await initSqliteSchema();
    const db = await getSqliteDb();

    const tableMapping = [
      { table: "facilities", key: STORAGE_KEYS.FACILITIES },
      { table: "medicines", key: STORAGE_KEYS.MEDICINES },
      { table: "inventory", key: STORAGE_KEYS.INVENTORY },
      { table: "facility_medicine_thresholds", key: STORAGE_KEYS.THRESHOLDS },
      { table: "patients", key: STORAGE_KEYS.PATIENTS },
      { table: "dispensing_records", key: STORAGE_KEYS.DISPENSING },
      { table: "requests", key: STORAGE_KEYS.REQUESTS },
      { table: "stock_returns", key: STORAGE_KEYS.STOCK_RETURNS },
      { table: "monthly_dispensing_summary", key: STORAGE_KEYS.DISPENSING_SUMMARY },
      { table: "other_programs", key: STORAGE_KEYS.OTHER_PROGRAMS },
      { table: "forecasting", key: STORAGE_KEYS.FORECASTING },
      { table: "profiles", key: STORAGE_KEYS.USERS },
      { table: "activity_logs", key: STORAGE_KEYS.ACTIVITY_LOGS },
      { table: "notifications", key: STORAGE_KEYS.NOTIFICATIONS },
      { table: "stock_deficit_audits", key: STORAGE_KEYS.DEFICIT_AUDITS },
    ];

    // Query all SQLite tables concurrently instead of 14 sequential round trips
    const tableResults = await Promise.all(
      tableMapping.map(async ({ table, key }) => {
        try {
          const rows =
            table === "inventory" ||
            table === "facility_medicine_thresholds" ||
            table === "monthly_dispensing_summary"
              ? await db.select(`SELECT * FROM ${table}`)
              : await db.select(`SELECT data_json FROM ${table}`);
          return { table, key, rows: rows || [], error: null };
        } catch (err) {
          return { table, key, rows: [], error: err };
        }
      })
    );

    const byTable = new Map(tableResults.map((r) => [r.table, r]));
    const cachedData = {};

    // Ensure facilities, medicines, and patients are parsed first so inventory rows
    // and BHW patient-referred dispensing rows can enrich cleanly
    const priorityOrder = new Map([
      ["facilities", 0],
      ["medicines", 1],
      ["patients", 2],
    ]);
    const orderedTables = [...tableMapping].sort(
      (a, b) => (priorityOrder.get(a.table) ?? 10) - (priorityOrder.get(b.table) ?? 10)
    );
    const bhwPatientIds = new Set();

    for (const { table, key } of orderedTables) {
      const entry = byTable.get(table);
      if (entry?.error) {
        console.warn(`Failed to restore ${table} from SQLite:`, entry.error);
        continue;
      }
      const rows = entry?.rows || [];
      try {
        if (rows.length > 0) {
          const medMap =
            table === "inventory"
              ? new Map((cachedData.medicines || []).map((m) => [m.id, m]))
              : null;
          const facMap =
            table === "inventory"
              ? new Map((cachedData.facilities || []).map((f) => [f.id, f]))
              : null;
          const parsed = rows
            .map((r) => {
              let item = null;
              if (r.data_json) {
                try {
                  item = JSON.parse(r.data_json);
                } catch {
    // localStorage / SQLite timestamp persistence failed — ignore.
  }
              }
              if (table === "facility_medicine_thresholds") {
                return {
                  ...(item || {}),
                  ...r,
                  is_custom: Boolean(r.is_custom),
                };
              }
              if (table === "monthly_dispensing_summary") {
                return r?.medicine_id && r?.month
                  ? {
                      facility_id: r.facility_id || null,
                      medicine_id: r.medicine_id,
                      month: r.month,
                      total_dispensed: Number(r.total_dispensed || 0),
                    }
                  : null;
              }
              if (table === "inventory") {
                const merged = { ...(item || {}), ...r };
                delete merged.data_json;
                if (!merged.medicine && merged.medicine_id && medMap) {
                  merged.medicine = medMap.get(merged.medicine_id) || null;
                }
                if (!merged.facility && merged.facility_id && facMap) {
                  merged.facility = facMap.get(merged.facility_id) || null;
                }
                return merged.id ? merged : null;
              }
              return item;
            })
            .filter(Boolean);
          const isBhwScoped =
            role === "BHW" &&
            Boolean(facilityId) &&
            [
              "inventory",
              "facility_medicine_thresholds",
              "monthly_dispensing_summary",
              "patients",
              "dispensing_records",
              "requests",
              "stock_returns",
              "forecasting",
            ].includes(table);
          const scopedRows = isBhwScoped
            ? parsed.filter((item) => {
                if (!item.facility_id || item.facility_id === facilityId) return true;
                if (table === "dispensing_records") {
                  // Preserve CHO partial-claim referral rows for patients belonging to this BHW facility
                  return (
                    item.referred_facility_id === facilityId ||
                    (item.patient_id && bhwPatientIds.has(String(item.patient_id)))
                  );
                }
                return false;
              })
            : parsed;
          if (table === "patients") {
            for (const p of scopedRows) {
              if (p?.id) bhwPatientIds.add(String(p.id));
            }
          }
          persistSnapshotQuotaSafe(key, scopedRows);
          cachedData[table] = scopedRows;
        } else {
          // Only seed [] when localStorage currently has no snapshot for this key;
          // an empty SQLite table caused by an offline/schema write issue must not wipe valid L1 cache.
          const existingRaw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
          if (!existingRaw) {
            persistSnapshotQuotaSafe(key, []);
            cachedData[table] = [];
          } else {
            try {
              cachedData[table] = JSON.parse(existingRaw);
            } catch {
              cachedData[table] = [];
            }
          }
        }
      } catch (tableErr) {
        console.warn(`Failed to restore ${table} from SQLite:`, tableErr);
      }
    }

    if (cachedData.inventory?.length || cachedData.facilities?.length) {
      const dashboard = compileDashboardSnapshot({
        inventory: cachedData.inventory || [],
        facilities: cachedData.facilities || [],
        patients: cachedData.patients || [],
        requests: cachedData.requests || [],
        dispensing: cachedData.dispensing_records || [],
        dispensingSummary: cachedData.monthly_dispensing_summary || [],
        thresholds: cachedData.facility_medicine_thresholds || [],
        forecasting: cachedData.forecasting || [],
        users: cachedData.profiles || [],
        facilityId,
        role,
      });
      persistSnapshotQuotaSafe(STORAGE_KEYS.DASHBOARD, dashboard);
    }

    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent("prds:inventory-changed"));
      window.dispatchEvent(new CustomEvent("prds:other-programs-changed"));
    }

    return true;
  } catch (err) {
    console.warn("restoreSnapshotsFromSqlite error:", err);
    return false;
  }
}

// --- Terminal Passcode Registry ---

export function getTerminalPasscodeAccounts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.TERMINAL_PASSCODES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((acc) => {
      if (!acc || typeof acc !== "object") return acc;
      if (!Object.prototype.hasOwnProperty.call(acc, "session")) return acc;
      const sanitized = { ...acc };
      delete sanitized.session;
      return sanitized;
    });
  } catch (err) {
    console.warn("Failed to read terminal passcodes registry:", err);
    return [];
  }
}

export function saveTerminalPasscodeAccount({
  user,
  profile,
  passcodeHash,
  encryptedSession = undefined,
}) {
  if (!user?.id || !passcodeHash) return;

  try {
    const accounts = getTerminalPasscodeAccounts();

    // Gather all candidate emails across user, profile, metadata, and OAuth identities
    const candidateEmails = [
      user.email,
      profile?.email,
      user.user_metadata?.email,
      ...(user.identities?.map((id) => id?.identity_data?.email) || []),
    ]
      .filter(Boolean)
      .map((e) => String(e).trim().toLowerCase());

    const userPhone = user.phone || profile?.phone_number || "";
    const userPhoneDigits = userPhone.replace(/\D/g, "");
    const userPhoneSuffix = userPhoneDigits.length >= 10 ? userPhoneDigits.slice(-10) : "";

    const existingAccount = accounts.find(
      (acc) =>
        acc.userId === user.id ||
        (candidateEmails.length > 0 &&
          (candidateEmails.includes((acc.email || "").toLowerCase()) ||
            acc.emails?.some((e) => candidateEmails.includes(e.toLowerCase())))) ||
        (userPhoneSuffix && acc.phoneNumber && acc.phoneNumber.replace(/\D/g, "").slice(-10) === userPhoneSuffix)
    );

    const mergedProfile = profile || existingAccount?.profile || null;
    const nextEncryptedSession =
      encryptedSession !== undefined
        ? encryptedSession
        : existingAccount?.encryptedSession || null;

    const allEmails = Array.from(
      new Set([
        ...candidateEmails,
        ...(existingAccount?.emails || []),
        existingAccount?.email,
      ].filter(Boolean).map((e) => e.trim().toLowerCase()))
    );

    const primaryEmail = allEmails[0] || (user.email || profile?.email || "").toLowerCase();

    const fullName =
      mergedProfile?.full_name ||
      [mergedProfile?.first_name, mergedProfile?.last_name].filter(Boolean).join(" ") ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      existingAccount?.fullName ||
      "";

    const facilityName =
      mergedProfile?.facility_name ||
      mergedProfile?.facility?.facility_name ||
      existingAccount?.facilityName ||
      "";

    const role = mergedProfile?.role || existingAccount?.role || "";

    const updatedAccount = {
      userId: user.id,
      email: primaryEmail,
      emails: allEmails,
      phoneNumber: userPhone || existingAccount?.phoneNumber || "",
      fullName,
      facilityName,
      role,
      passcodeHash,
      user,
      profile: mergedProfile,
      encryptedSession: nextEncryptedSession,
      updatedAt: new Date().toISOString(),
    };

    const filtered = accounts.filter(
      (acc) =>
        acc.userId !== user.id &&
        (!primaryEmail || acc.email?.toLowerCase() !== primaryEmail) &&
        (!userPhoneSuffix || !acc.phoneNumber || acc.phoneNumber.replace(/\D/g, "").slice(-10) !== userPhoneSuffix)
    );

    filtered.push(updatedAccount);
    localStorage.setItem(STORAGE_KEYS.TERMINAL_PASSCODES, JSON.stringify(filtered));

    if (isTauriEnvironment()) {
      enqueueSqliteMetadataWrite(async (db) => {
        await db.execute(
          "INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)",
          [`passcode_${user.id}`, JSON.stringify(updatedAccount)]
        );
      });
    }
  } catch (err) {
    console.warn("Failed to save terminal passcode account:", err);
  }
}

export function getTerminalPasscodeAccount(identifier) {
  if (!identifier) return null;
  const clean = identifier.trim().toLowerCase();
  const cleanDigits = clean.replace(/\D/g, "");
  const cleanSuffix = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : "";
  const accounts = getTerminalPasscodeAccounts();

  return (
    accounts.find((acc) => {
      if (acc.userId && acc.userId.toLowerCase() === clean) return true;
      if (acc.email && acc.email.toLowerCase() === clean) return true;
      if (Array.isArray(acc.emails) && acc.emails.some((e) => e.toLowerCase() === clean)) return true;
      if (acc.profile?.email && acc.profile.email.toLowerCase() === clean) return true;
      if (acc.user?.email && acc.user.email.toLowerCase() === clean) return true;
      if (acc.user?.user_metadata?.email && acc.user.user_metadata.email.toLowerCase() === clean) return true;
      if (acc.phoneNumber) {
        const normAccountPhone = acc.phoneNumber.replace(/\D/g, "");
        if (cleanDigits && normAccountPhone) {
          if (normAccountPhone === cleanDigits) return true;
          const accountSuffix = normAccountPhone.length >= 10 ? normAccountPhone.slice(-10) : "";
          if (cleanSuffix && accountSuffix && cleanSuffix === accountSuffix) {
            return true;
          }
        }
      }
      return false;
    }) || null
  );
}

export function removeTerminalPasscodeAccount(userIdOrIdentifier) {
  if (!userIdOrIdentifier) return;
  try {
    const clean = userIdOrIdentifier.trim().toLowerCase();
    const cleanDigits = clean.replace(/\D/g, "");
    const cleanSuffix = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : "";
    const accounts = getTerminalPasscodeAccounts();
    const filtered = accounts.filter((acc) => {
      if (acc.userId && (acc.userId === userIdOrIdentifier || acc.userId.toLowerCase() === clean)) {
        return false;
      }
      if (acc.email && acc.email.toLowerCase() === clean) {
        return false;
      }
      if (acc.phoneNumber && cleanDigits) {
        const accDigits = acc.phoneNumber.replace(/\D/g, "");
        if (accDigits === cleanDigits) return false;
        const accSuffix = accDigits.length >= 10 ? accDigits.slice(-10) : "";
        if (cleanSuffix && accSuffix && cleanSuffix === accSuffix) return false;
      }
      return true;
    });
    localStorage.setItem(STORAGE_KEYS.TERMINAL_PASSCODES, JSON.stringify(filtered));

    if (isTauriEnvironment()) {
      enqueueSqliteMetadataWrite(async (db) => {
        await db.execute("DELETE FROM sync_metadata WHERE key = ?", [
          `passcode_${userIdOrIdentifier}`,
        ]);
      });
    }
  } catch (err) {
    console.warn("Failed to remove terminal passcode account:", err);
  }
}

// --- Data Snapshot Persistence ---

const HISTORY_SNAPSHOT_MAX_ITEMS = 1000;
const CAPPED_HISTORY_KEYS = new Set([
  STORAGE_KEYS.ACTIVITY_LOGS,
  STORAGE_KEYS.DISPENSING,
  STORAGE_KEYS.REQUESTS,
  STORAGE_KEYS.FORECASTING,
  STORAGE_KEYS.PATIENTS,
  STORAGE_KEYS.STOCK_RETURNS,
  STORAGE_KEYS.OTHER_PROGRAMS,
]);

function slimInventoryForStorage(rows) {
  return rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const rest = { ...row };
    delete rest.facility;
    delete rest.medicine;
    return rest;
  });
}

function hydrateInventoryFromStorage(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const medicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
  const facilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
  const medMap = Array.isArray(medicines)
    ? new Map(medicines.filter((m) => m?.id).map((m) => [m.id, m]))
    : null;
  const facMap = Array.isArray(facilities)
    ? new Map(facilities.filter((f) => f?.id).map((f) => [f.id, f]))
    : null;

  return rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const next = { ...row };
    if (!next.medicine && next.medicine_id && medMap) {
      next.medicine = medMap.get(next.medicine_id) || null;
    }
    if (!next.facility && next.facility_id && facMap) {
      next.facility = facMap.get(next.facility_id) || null;
    }
    return next;
  });
}

function mergeExistingRecordFieldsById(existingRows, incomingRows) {
  if (!Array.isArray(existingRows) || existingRows.length === 0 || !Array.isArray(incomingRows)) {
    return incomingRows;
  }
  const existingById = new Map();
  for (const row of existingRows) {
    if (row?.id) existingById.set(String(row.id), row);
  }
  if (existingById.size === 0) return incomingRows;
  return incomingRows.map((item) => {
    if (!item || typeof item !== "object" || !item.id) return item;
    const prev = existingById.get(String(item.id));
    if (!prev) return item;
    return { ...prev, ...item };
  });
}

function persistSnapshotQuotaSafe(key, data) {
  ensureSnapshotCacheFresh();
  let normalizedData = data;
  if (key === STORAGE_KEYS.FACILITIES && Array.isArray(data)) {
    const existingFacilities = memorySnapshotCache.get(key) ?? (() => {
      try {
        const raw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
        return raw ? JSON.parse(raw) : [];
      } catch {
        return [];
      }
    })();
    normalizedData = mergeExistingRecordFieldsById(existingFacilities, data);
  }
  if (normalizedData !== undefined && normalizedData !== null) {
    memorySnapshotCache.set(key, normalizedData);
  }
  if (key === STORAGE_KEYS.MEDICINES || key === STORAGE_KEYS.FACILITIES) {
    // Allow INVENTORY to re-hydrate medicine/facility relations on next read if it was cached early.
    memorySnapshotCache.delete(STORAGE_KEYS.INVENTORY);
  }
  if (typeof localStorage === "undefined") return false;
  const storagePayload =
    Array.isArray(normalizedData) && key === STORAGE_KEYS.INVENTORY
      ? slimInventoryForStorage(normalizedData)
      : normalizedData;
  try {
    if (storagePayload !== undefined && storagePayload !== null) {
      localStorage.setItem(key, JSON.stringify(storagePayload));
    }
    return true;
  } catch (err) {
    if (Array.isArray(data) && CAPPED_HISTORY_KEYS.has(key) && data.length > HISTORY_SNAPSHOT_MAX_ITEMS) {
      try {
        localStorage.setItem(key, JSON.stringify(data.slice(0, HISTORY_SNAPSHOT_MAX_ITEMS)));
        return true;
      } catch (cappedErr) {
        console.warn(`Failed to persist capped ${key} snapshot in localStorage:`, cappedErr);
      }
    }
    console.warn(`Failed to persist ${key} in localStorage (kept in memory/SQLite cache):`, err);
    return false;
  }
}

export function saveSnapshot(key, data) {
  if (typeof localStorage === "undefined") return false;
  if (!getCachedUserSession().user) return false;
  return persistSnapshotQuotaSafe(key, data);
}

export function getSnapshot(key, fallback = []) {
  if (typeof localStorage === "undefined") return fallback;
  ensureSnapshotCacheFresh();
  if (memorySnapshotCache.has(key)) {
    return memorySnapshotCache.get(key);
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const value =
      key === STORAGE_KEYS.INVENTORY && Array.isArray(parsed)
        ? hydrateInventoryFromStorage(parsed)
        : parsed;
    memorySnapshotCache.set(key, value);
    return value;
  } catch (err) {
    console.warn(`Failed to read snapshot for ${key}:`, err);
    return fallback;
  }
}

export { STORAGE_KEYS };
