/**
 * Offline Mutation Outbox Queue
 * Dual-layer persistent queue (localStorage + SQLite) for offline operations.
 * Stores mutations locally while offline and pushes seamlessly to Supabase
 * as soon as network connectivity is detected.
 */

import { supabase } from "../client/supabase.js";
import {
  batchDeleteByIds,
  getSqliteDb,
  initSqliteSchema,
  isTauriEnvironment,
} from "../database/sqliteClient.js";
import { getCachedUserSession, getSnapshot, saveSnapshot, STORAGE_KEYS } from "../database/snapshotStore.js";
import { getMutationFailureStatus } from "../client/networkErrorUtils.js";
import { isCurrentNetworkOnline } from "./networkStatus.js";
import { restoreSupabaseSessionIfAvailable } from "../services/auth/authSessionRestore.js";

const OUTBOX_STORAGE_KEY = "prds_offline_outbox_queue";
const SUPPORTED_MUTATION_TYPES = new Set(["RPC", "INSERT", "UPDATE", "DELETE"]);
const RETIRED_TRANSFER_MUTATION_TARGETS = new Set([
  "stock_transfers",
  "stock_transfer_items",
  "stock_transfer_fulfillments",
  "get_stock_transfer_allocation_batches",
  "submit_bhw_stock_transfer_request",
  "create_cho_stock_transfer",
  "approve_stock_transfer",
  "allocate_stock_transfer_for_pickup",
  "reject_stock_transfer_request",
  "confirm_stock_transfer_received",
]);
const listeners = new Set();
const outboxListeners = new Set();
let cachedPendingCount = 0;

export const filterMutationsForUser = (mutations, userId) =>
  userId ? mutations.filter((item) => item.user_id === userId) : [];

export const isRetiredTransferMutation = (item) => {
  const target = String(item?.target || "").toLowerCase();
  return RETIRED_TRANSFER_MUTATION_TARGETS.has(target) || target.includes("stock_transfer");
};

export const isOrphanedNotificationMutation = (item) => {
  if (String(item?.target || "").toLowerCase() !== "notifications") return false;
  const msg = String(item?.error_message || "").toLowerCase();
  return (
    item.status === "FAILED" ||
    msg.includes("row-level security") ||
    msg.includes("violates row-level") ||
    msg.includes("permission")
  );
};

const mutationStatusPriority = { PENDING: 0, FAILED: 1, SYNCED: 2 };

export function mergeMutationQueues(...queues) {
  const byId = new Map();
  const missingIds = [];

  queues.flat().forEach((rawItem) => {
    const item =
      typeof rawItem?.created_at === "string" && rawItem.created_at.includes(" ")
        ? {
            ...rawItem,
            created_at: `${rawItem.created_at.replace(" ", "T")}${rawItem.created_at.endsWith("Z") ? "" : "Z"}`,
          }
        : rawItem;
    if (!item.id) {
      missingIds.push(item);
      return;
    }
    const current = byId.get(item.id);
    if (!current || (mutationStatusPriority[item.status] ?? 0) >= (mutationStatusPriority[current.status] ?? 0)) {
      byId.set(item.id, item);
    }
  });

  return [...byId.values(), ...missingIds].sort((first, second) => {
    const firstTs = String(first.created_at || "").replace(" ", "T");
    const secondTs = String(second.created_at || "").replace(" ", "T");
    return firstTs.localeCompare(secondTs);
  });
}

export const createOfflineInsertPayload = (payload) => ({
  ...payload,
  id: payload.id || globalThis.crypto.randomUUID(),
});

export function assertMutationAffectedRow(mutationType, payload, data, target) {
  if (["UPDATE", "DELETE"].includes(mutationType) && payload.id && !data?.length) {
    throw new Error(`Queued ${mutationType.toLowerCase()} found no ${target} row with id ${payload.id}.`);
  }
}

const getCachedOwnerId = () => getCachedUserSession().user?.id || null;

// Read memory queue initialized from localStorage
function readLocalStorageQueue() {
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeLocalStorageQueue(queue) {
  try {
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(queue));
  } catch (err) {
    console.warn("Failed to write offline outbox queue to localStorage:", err);
  }
}

let memoryQueue = typeof window !== "undefined" ? readLocalStorageQueue() : [];

async function discardRetiredTransferMutations(userId, entries) {
  const retiredIds = new Set(
    entries
      .filter(isRetiredTransferMutation)
      .map((item) => item.id)
      .filter(Boolean)
  );
  if (retiredIds.size === 0) return false;

  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      for (const id of retiredIds) {
        if (userId) {
          await db.execute(
            "DELETE FROM offline_mutation_queue WHERE id = ? AND user_id = ?",
            [id, userId]
          );
        } else {
          await db.execute(
            "DELETE FROM offline_mutation_queue WHERE id = ?",
            [id]
          );
        }
      }
    } catch (err) {
      console.warn("Failed to discard retired transfer mutations from SQLite:", err);
    }
  }

  memoryQueue = readLocalStorageQueue().filter(
    (item) => !( (!userId || item.user_id === userId) && (retiredIds.has(item.id) || isRetiredTransferMutation(item)))
  );
  writeLocalStorageQueue(memoryQueue);
  return true;
}

async function discardOrphanedNotificationMutations(userId, entries) {
  const orphanedIds = new Set(
    entries
      .filter(isOrphanedNotificationMutation)
      .map((item) => item.id)
      .filter(Boolean)
  );
  if (orphanedIds.size === 0) return false;

  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      for (const id of orphanedIds) {
        if (userId) {
          await db.execute(
            "DELETE FROM offline_mutation_queue WHERE id = ? AND user_id = ?",
            [id, userId]
          );
        } else {
          await db.execute(
            "DELETE FROM offline_mutation_queue WHERE id = ?",
            [id]
          );
        }
      }
    } catch (err) {
      console.warn("Failed to discard orphaned notification mutations from SQLite:", err);
    }
  }

  memoryQueue = readLocalStorageQueue().filter(
    (item) => !( (!userId || item.user_id === userId) && (orphanedIds.has(item.id) || isOrphanedNotificationMutation(item)))
  );
  writeLocalStorageQueue(memoryQueue);
  return true;
}

async function getQueueEntries(userId) {
  if (!userId) return [];

  await initSqliteSchema();
  let sqliteRows = [];
  let sqliteReadSucceeded = false;
  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      sqliteRows = await db.select(
        `SELECT * FROM offline_mutation_queue WHERE user_id = ? ORDER BY created_at ASC`,
        [userId]
      );
      sqliteReadSucceeded = true;
    } catch (err) {
      console.warn("Failed to read mutations from SQLite:", err);
    }
  }

  memoryQueue = readLocalStorageQueue();
  const localRows = filterMutationsForUser(memoryQueue, userId);

  // If SQLite read succeeded, backfill missing items and reconcile
  if (sqliteReadSucceeded) {
    const sqliteIds = new Set(sqliteRows.map((item) => item.id));

    if (isTauriEnvironment()) {
      const missingInSqlite = localRows.filter(
        (item) => item.status !== "SYNCED" && !sqliteIds.has(item.id)
      );
      if (missingInSqlite.length > 0) {
        try {
          const db = await getSqliteDb();
          for (const item of missingInSqlite) {
            await db.execute(
              `INSERT OR REPLACE INTO offline_mutation_queue (id, user_id, facility_id, mutation_type, target, payload_json, status, retry_count, error_message, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                item.id,
                item.user_id,
                item.facility_id || null,
                item.mutation_type,
                item.target,
                typeof item.payload_json === "string" ? item.payload_json : JSON.stringify(item.payload_json),
                item.status || "PENDING",
                item.retry_count || 0,
                item.error_message || null,
                item.created_at || new Date().toISOString(),
              ]
            );
          }
        } catch (err) {
          console.warn("Failed to backfill missing user mutations to SQLite:", err);
        }
      }
    }

    const reconciledLocalQueue = memoryQueue.filter((item) =>
      item.user_id !== userId || item.status !== "SYNCED" || sqliteIds.has(item.id)
    );
    if (reconciledLocalQueue.length !== memoryQueue.length) {
      memoryQueue = reconciledLocalQueue;
      writeLocalStorageQueue(memoryQueue);
    }
  }

  const mergedQueue = filterMutationsForUser(mergeMutationQueues(sqliteRows, localRows), userId);
  await discardRetiredTransferMutations(userId, mergedQueue);
  await discardOrphanedNotificationMutations(userId, mergedQueue);
  return mergedQueue.filter((item) => !isRetiredTransferMutation(item) && !isOrphanedNotificationMutation(item));
}

export async function getAllQueueEntries() {
  await initSqliteSchema();
  let sqliteRows = [];
  let sqliteReadSucceeded = false;
  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      sqliteRows = await db.select(
        `SELECT * FROM offline_mutation_queue ORDER BY created_at ASC`
      );
      sqliteReadSucceeded = true;
    } catch (err) {
      console.warn("Failed to read all mutations from SQLite:", err);
    }
  }

  memoryQueue = readLocalStorageQueue();

  if (sqliteReadSucceeded) {
    const sqliteIds = new Set(sqliteRows.map((item) => item.id));

    if (isTauriEnvironment()) {
      const missingInSqlite = memoryQueue.filter(
        (item) => item.id && item.status !== "SYNCED" && !sqliteIds.has(item.id)
      );
      if (missingInSqlite.length > 0) {
        try {
          const db = await getSqliteDb();
          for (const item of missingInSqlite) {
            await db.execute(
              `INSERT OR REPLACE INTO offline_mutation_queue (id, user_id, facility_id, mutation_type, target, payload_json, status, retry_count, error_message, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                item.id,
                item.user_id,
                item.facility_id || null,
                item.mutation_type,
                item.target,
                typeof item.payload_json === "string" ? item.payload_json : JSON.stringify(item.payload_json),
                item.status || "PENDING",
                item.retry_count || 0,
                item.error_message || null,
                item.created_at || new Date().toISOString(),
              ]
            );
          }
        } catch (err) {
          console.warn("Failed to backfill missing global mutations to SQLite:", err);
        }
      }
    }

    const reconciledLocalQueue = memoryQueue.filter((item) =>
      item.status !== "SYNCED" || sqliteIds.has(item.id)
    );
    if (reconciledLocalQueue.length !== memoryQueue.length) {
      memoryQueue = reconciledLocalQueue;
      writeLocalStorageQueue(memoryQueue);
    }
  }

  const mergedQueue = mergeMutationQueues(sqliteRows, memoryQueue);
  await discardRetiredTransferMutations(null, mergedQueue);
  await discardOrphanedNotificationMutations(null, mergedQueue);
  return mergedQueue.filter((item) => !isRetiredTransferMutation(item) && !isOrphanedNotificationMutation(item));
}

export async function getAllPendingMutations() {
  return (await getAllQueueEntries()).filter((item) => item.status === "PENDING");
}

function notifyCountListeners() {
  listeners.forEach((listener) => listener(cachedPendingCount));
}

function notifyQueueChange({ notifyOutbox = true } = {}) {
  notifyCountListeners();
  if (!notifyOutbox) return;
  outboxListeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.warn("Outbox queue listener error:", e);
    }
  });
}

let cachedPendingOwnerId = null;
let lastObservedStorage = null;

function ensureCountStorageFresh(userId) {
  const currentStorage = typeof localStorage !== "undefined" ? localStorage : null;
  if (currentStorage !== lastObservedStorage || cachedPendingOwnerId !== userId) {
    lastObservedStorage = currentStorage;
    cachedPendingOwnerId = null;
    return false;
  }
  return true;
}

// Single-process promise mutex for all memoryQueue / localStorage / SQLite outbox state
// transitions so concurrent OUTBOX_CONCURRENCY workers and unawaited enqueueMutation calls
// cannot clobber each other across async yields.
let outboxMutationLock = Promise.resolve();
function runWithOutboxLock(fn) {
  const next = outboxMutationLock.catch(() => {}).then(fn);
  outboxMutationLock = next.catch(() => {});
  return next;
}

export async function enqueueMutation({
  userId = null,
  facilityId = null,
  mutationType, // 'RPC' | 'INSERT' | 'UPDATE' | 'DELETE'
  target,       // function name or table name
  payload,      // parameters or row data
}) {
  if (!mutationType || !target) {
    throw new Error("mutationType and target are required");
  }

  if (!SUPPORTED_MUTATION_TYPES.has(mutationType)) {
    throw new Error(`Unsupported mutation type: ${mutationType}`);
  }

  const activeUserId = getCachedOwnerId();
  if (!activeUserId || (userId && userId !== activeUserId)) {
    throw new Error("An active signed-in user is required to queue this change.");
  }
  userId = activeUserId;

  return runWithOutboxLock(async () => {
    await initSqliteSchema();
    const id = "mut_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
    const payloadJson = JSON.stringify(payload);

    const newEntry = {
      id,
      user_id: userId,
      facility_id: facilityId,
      mutation_type: mutationType,
      target,
      payload_json: payloadJson,
      status: "PENDING",
      retry_count: 0,
      created_at: new Date().toISOString(),
    };

    // 1. Always persist to localStorage for instant web/webview durability.
    // Reuse current in-memory queue when localStorage instance hasn't changed to avoid O(N^2) JSON.parse.
    const storageIsCurrent = ensureCountStorageFresh(userId);
    if (!storageIsCurrent) {
      memoryQueue = readLocalStorageQueue();
    }
    memoryQueue.push(newEntry);
    writeLocalStorageQueue(memoryQueue);

    // 2. Also persist to SQLite if running in desktop environment
    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        await db.execute(
          `INSERT INTO offline_mutation_queue (id, user_id, facility_id, mutation_type, target, payload_json, status, retry_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 0, ?)`,
          [id, userId, facilityId, mutationType, target, payloadJson, newEntry.created_at]
        );
      } catch (err) {
        console.warn("Failed to write mutation to SQLite:", err);
      }
    }

    if (storageIsCurrent && cachedPendingOwnerId === userId) {
      cachedPendingCount += 1;
      notifyQueueChange({ notifyOutbox: true });
    } else {
      await refreshPendingCount({ notifyOutbox: true });
    }
    return id;
  });
}

export async function getPendingMutations(userId = getCachedOwnerId()) {
  if (!userId) return [];
  return (await getQueueEntries(userId)).filter((item) => item.status === "PENDING");
}

export async function markMutationsSyncedBatch(ids, { notify = true } = {}) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  return runWithOutboxLock(async () => {
    const idSet = new Set(ids);
    const userId = getCachedOwnerId();
    const storageIsCurrent = ensureCountStorageFresh(userId);
    if (!storageIsCurrent) {
      memoryQueue = readLocalStorageQueue();
    }

    let removedPendingCount = 0;
    if (isTauriEnvironment()) {
      // Crash-safe ordering (SCEN-4): persist SYNCED tombstones in localStorage BEFORE
      // deleting from SQLite so a force-close mid-drain never resurrects a synced mutation.
      const seenIds = new Set();
      memoryQueue = readLocalStorageQueue().map((item) => {
        if (!idSet.has(item.id)) return item;
        seenIds.add(item.id);
        if (item.user_id === userId && item.status === "PENDING") removedPendingCount += 1;
        return { ...item, status: "SYNCED" };
      });
      for (const id of idSet) {
        if (!seenIds.has(id)) {
          memoryQueue.push({ id, user_id: userId, status: "SYNCED" });
        }
      }
      writeLocalStorageQueue(memoryQueue);

      let sqliteDeleted = false;
      try {
        const db = await getSqliteDb();
        await batchDeleteByIds(db, "offline_mutation_queue", ids, 200);
        sqliteDeleted = true;
      } catch (err) {
        console.warn("Failed to batch-delete synced mutations from SQLite:", err);
      }

      if (sqliteDeleted) {
        memoryQueue = readLocalStorageQueue().filter((item) => !idSet.has(item.id));
        writeLocalStorageQueue(memoryQueue);
      }
    } else {
      memoryQueue = readLocalStorageQueue().filter((item) => {
        if (!idSet.has(item.id)) return true;
        if (item.user_id === userId && item.status === "PENDING") removedPendingCount += 1;
        return false;
      });
      writeLocalStorageQueue(memoryQueue);
    }

    if (storageIsCurrent && cachedPendingOwnerId === userId) {
      cachedPendingCount = Math.max(0, cachedPendingCount - removedPendingCount);
      if (notify) notifyQueueChange({ notifyOutbox: true });
    } else if (notify) {
      await refreshPendingCount({ notifyOutbox: true });
    }
  });
}

export async function markMutationSynced(id) {
  return runWithOutboxLock(async () => {
    const userId = getCachedOwnerId();
    const storageIsCurrent = ensureCountStorageFresh(userId);
    if (!storageIsCurrent) {
      memoryQueue = readLocalStorageQueue();
    }

    const existingIndex = memoryQueue.findIndex((entry) => entry.id === id);
    const wasPendingForOwner =
      existingIndex >= 0 &&
      memoryQueue[existingIndex].user_id === userId &&
      memoryQueue[existingIndex].status === "PENDING";

    if (!isTauriEnvironment()) {
      if (existingIndex >= 0) {
        memoryQueue.splice(existingIndex, 1);
        writeLocalStorageQueue(memoryQueue);
      }
    } else {
      // Phase 1: Mark SYNCED in localStorage before awaiting SQLite delete (crash recovery).
      if (existingIndex >= 0) {
        memoryQueue[existingIndex].status = "SYNCED";
      } else {
        memoryQueue.push({ id, user_id: userId, status: "SYNCED" });
      }
      writeLocalStorageQueue(memoryQueue);

      let sqliteDeleted = false;
      try {
        const db = await getSqliteDb();
        await db.execute(`DELETE FROM offline_mutation_queue WHERE id = ?`, [id]);
        sqliteDeleted = true;
      } catch (err) {
        console.warn("Failed to delete synced mutation from SQLite:", err);
      }

      if (sqliteDeleted) {
        memoryQueue = readLocalStorageQueue().filter((item) => item.id !== id);
        writeLocalStorageQueue(memoryQueue);
      }
    }

    if (storageIsCurrent && cachedPendingOwnerId === userId) {
      if (wasPendingForOwner) {
        cachedPendingCount = Math.max(0, cachedPendingCount - 1);
      }
      notifyQueueChange({ notifyOutbox: true });
    } else {
      await refreshPendingCount({ notifyOutbox: true });
    }
  });
}

export async function markMutationFailed(id, errorMessage, status = "FAILED", { notify = true } = {}) {
  return runWithOutboxLock(async () => {
    const userId = getCachedOwnerId();
    const storageIsCurrent = ensureCountStorageFresh(userId);

    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        await db.execute(
          `UPDATE offline_mutation_queue
           SET status = ?, retry_count = retry_count + 1, error_message = ?
           WHERE id = ?`,
          [status, errorMessage, id]
        );
      } catch (err) {
        console.warn("Failed to update failed mutation in SQLite:", err);
      }
    }

    memoryQueue = readLocalStorageQueue();
    let transitionedFromPending = false;
    const item = memoryQueue.find((entry) => entry.id === id);
    if (item) {
      transitionedFromPending = item.user_id === userId && item.status === "PENDING" && status !== "PENDING";
      item.status = status;
      item.retry_count = (item.retry_count || 0) + 1;
      item.error_message = errorMessage;
      writeLocalStorageQueue(memoryQueue);
    } else if (status === "FAILED") {
      memoryQueue.push({ id, user_id: userId, status, error_message: errorMessage });
      writeLocalStorageQueue(memoryQueue);
    }

    if (storageIsCurrent && cachedPendingOwnerId === userId) {
      if (transitionedFromPending) {
        cachedPendingCount = Math.max(0, cachedPendingCount - 1);
      }
      if (notify) notifyQueueChange({ notifyOutbox: true });
    } else if (notify) {
      await refreshPendingCount({ notifyOutbox: true });
    }
  });
}

export async function refreshPendingCount({ notifyOutbox = false } = {}) {
  const userId = getCachedOwnerId();
  if (!userId) {
    cachedPendingOwnerId = null;
    cachedPendingCount = 0;
    notifyQueueChange({ notifyOutbox });
    return cachedPendingCount;
  }

  ensureCountStorageFresh(userId);
  let counted = null;

  if (isTauriEnvironment()) {
    try {
      await initSqliteSchema();
      const db = await getSqliteDb();
      const rows = await db.select(
        `SELECT id, target, error_message FROM offline_mutation_queue
         WHERE user_id = ? AND status = 'PENDING' AND lower(COALESCE(target, '')) NOT LIKE '%stock_transfer%'`,
        [userId]
      );
      if (Array.isArray(rows)) {
        const syncedTombstoneIds = new Set(
          readLocalStorageQueue()
            .filter((item) => item?.status === "SYNCED" && item?.id)
            .map((item) => item.id)
        );
        const visibleSqliteRows = rows.filter(
          (row) => !syncedTombstoneIds.has(row.id) && !isOrphanedNotificationMutation(row)
        );
        const sqliteIds = new Set(rows.map((row) => row.id));
        const localOnlyPendingCount = readLocalStorageQueue().filter(
          (item) =>
            item.user_id === userId &&
            item.status === "PENDING" &&
            !sqliteIds.has(item.id) &&
            !isRetiredTransferMutation(item) &&
            !isOrphanedNotificationMutation(item)
        ).length;
        counted = visibleSqliteRows.length + localOnlyPendingCount;
      }
    } catch (sqliteErr) {
      console.warn("Failed to count SQLite pending outbox mutations:", sqliteErr);
    }
  }

  if (counted === null) {
    const localRows = readLocalStorageQueue();
    let n = 0;
    for (const item of localRows) {
      if (
        item.user_id === userId &&
        item.status === "PENDING" &&
        !isRetiredTransferMutation(item) &&
        !isOrphanedNotificationMutation(item)
      ) {
        n += 1;
      }
    }
    counted = n;
  }

  cachedPendingOwnerId = userId;
  cachedPendingCount = counted;
  notifyQueueChange({ notifyOutbox });
  return cachedPendingCount;
}

export async function getFailedMutationCount() {
  const userId = getCachedOwnerId();
  if (!userId) return 0;
  return (await getQueueEntries(userId)).filter((item) => item.status === "FAILED").length;
}

export async function getOutboxSummaryByOwnership(userId = getCachedOwnerId()) {
  const entries = await getAllQueueEntries();
  const summary = {
    ownPendingCount: 0,
    ownFailedCount: 0,
    otherPendingCount: 0,
    otherFailedCount: 0,
  };

  for (const item of entries) {
    if (item.status !== "PENDING" && item.status !== "FAILED") continue;
    const isOtherUser = Boolean(userId && item.user_id && item.user_id !== userId);
    if (isOtherUser) {
      if (item.status === "PENDING") summary.otherPendingCount += 1;
      else summary.otherFailedCount += 1;
    } else if (userId && (!item.user_id || item.user_id === userId)) {
      if (item.status === "PENDING") summary.ownPendingCount += 1;
      else summary.ownFailedCount += 1;
    }
  }

  return summary;
}

export async function retryFailedMutations(userId = getCachedOwnerId()) {
  if (!userId) return 0;

  const failed = (await getQueueEntries(userId)).filter((item) => item.status === "FAILED");
  if (failed.length === 0) return 0;

  if (isTauriEnvironment()) {
    const db = await getSqliteDb();
    for (const item of failed) {
      await db.execute(
        "UPDATE offline_mutation_queue SET status = 'PENDING', error_message = NULL WHERE id = ? AND user_id = ? AND status = 'FAILED'",
        [item.id, userId]
      );
    }
  }

  const failedIds = new Set(failed.map((item) => item.id));
  memoryQueue = readLocalStorageQueue().map((item) =>
    item.user_id === userId && failedIds.has(item.id)
      ? { ...item, status: "PENDING", error_message: null }
      : item
  );
  writeLocalStorageQueue(memoryQueue);
  await refreshPendingCount({ notifyOutbox: true });
  return failed.length;
}

export function subscribeQueueCount(callback) {
  listeners.add(callback);
  callback(cachedPendingCount);

  return () => {
    listeners.delete(callback);
  };
}

export function subscribeOutboxQueue(callback) {
  outboxListeners.add(callback);
  return () => {
    outboxListeners.delete(callback);
  };
}

export async function getOutboxEntries(userId = getCachedOwnerId()) {
  if (!userId) return [];
  const entries = await getQueueEntries(userId);
  return entries
    .filter((item) => item.status === "PENDING" || item.status === "FAILED")
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
}

export async function getOtherUsersOutboxEntries(userId = getCachedOwnerId()) {
  const entries = await getAllQueueEntries();
  return entries
    .filter(
      (item) =>
        (item.status === "PENDING" || item.status === "FAILED") &&
        Boolean(userId && item.user_id && item.user_id !== userId)
    )
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
}

export async function retryMutation(id, userId = getCachedOwnerId()) {
  if (!userId || !id) return false;

  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      await db.execute(
        "UPDATE offline_mutation_queue SET status = 'PENDING', error_message = NULL WHERE id = ? AND user_id = ?",
        [id, userId]
      );
    } catch (err) {
      console.warn("Failed to retry mutation in SQLite:", err);
    }
  }

  memoryQueue = readLocalStorageQueue().map((item) =>
    item.user_id === userId && item.id === id
      ? { ...item, status: "PENDING", error_message: null }
      : item
  );
  writeLocalStorageQueue(memoryQueue);
  await refreshPendingCount({ notifyOutbox: true });
  return true;
}

export async function dismissMutation(id, userId = getCachedOwnerId()) {
  if (!userId || !id) return false;
  return runWithOutboxLock(async () => {
    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        await db.execute(
          "DELETE FROM offline_mutation_queue WHERE id = ? AND user_id = ?",
          [id, userId]
        );
      } catch (err) {
        console.warn("Failed to delete mutation in SQLite:", err);
      }
    }

    memoryQueue = readLocalStorageQueue().filter(
      (item) => !(item.user_id === userId && item.id === id)
    );
    writeLocalStorageQueue(memoryQueue);
    await refreshPendingCount({ notifyOutbox: true });
    return true;
  });
}

export async function dismissOtherUserMutation(id) {
  if (!id) return false;
  return runWithOutboxLock(async () => {
    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        await db.execute("DELETE FROM offline_mutation_queue WHERE id = ?", [id]);
      } catch (err) {
        console.warn("Failed to delete other-user mutation in SQLite:", err);
      }
    }

    memoryQueue = readLocalStorageQueue().filter((item) => item.id !== id);
    writeLocalStorageQueue(memoryQueue);
    await refreshPendingCount({ notifyOutbox: true });
    return true;
  });
}

export async function reconcileOfflineProgramId(oldId, newId) {
  if (!oldId || !newId || oldId === newId) return;

  const programTargets = new Set([
    "complete_other_program",
    "cancel_other_program",
    "save_other_program",
    "start_other_program",
  ]);

  await runWithOutboxLock(async () => {
    // 1. Update in-memory / localStorage outbox queue
    memoryQueue = readLocalStorageQueue().map((entry) => {
      if (programTargets.has(entry.target)) {
        try {
          const p = typeof entry.payload_json === "string" ? JSON.parse(entry.payload_json) : entry.payload_json;
          if (p?.p_program_id === oldId) {
            p.p_program_id = newId;
            return { ...entry, payload_json: JSON.stringify(p) };
          }
        } catch (parseErr) {
          console.warn("Failed to parse outbox program payload during reconciliation:", parseErr);
        }
      }
      return entry;
    });
    writeLocalStorageQueue(memoryQueue);

    // 2. Update local SQLite in Tauri desktop environment
    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        const existingRows = await db.select(
          "SELECT id, data_json FROM other_programs WHERE id = ?",
          [oldId]
        );
        if (existingRows?.length > 0) {
          let updatedDataJson = existingRows[0].data_json;
          try {
            const parsed = JSON.parse(updatedDataJson);
            parsed.id = newId;
            parsed.is_offline_pending = false;
            updatedDataJson = JSON.stringify(parsed);
          } catch (parseErr) {
            console.warn("Failed to parse SQLite other_programs data_json during reconciliation:", parseErr);
          }
          await db.execute(
            "UPDATE other_programs SET id = ?, data_json = ? WHERE id = ?",
            [newId, updatedDataJson, oldId]
          );
        } else {
          await db.execute(
            "UPDATE other_programs SET id = ? WHERE id = ?",
            [newId, oldId]
          );
        }

        const queueRows = await db.select(
          "SELECT id, payload_json FROM offline_mutation_queue WHERE target IN ('complete_other_program', 'cancel_other_program', 'save_other_program', 'start_other_program')"
        );
        for (const row of queueRows || []) {
          try {
            const p = typeof row.payload_json === "string" ? JSON.parse(row.payload_json) : row.payload_json;
            if (p?.p_program_id === oldId) {
              p.p_program_id = newId;
              await db.execute(
                "UPDATE offline_mutation_queue SET payload_json = ? WHERE id = ?",
                [JSON.stringify(p), row.id]
              );
            }
          } catch (parseErr) {
            console.warn("Failed to update SQLite outbox program ID during reconciliation:", parseErr);
          }
        }
      } catch (e) {
        console.warn("Failed to reconcile offline program ID in SQLite:", e);
      }
    }

    // 3. Update snapshot store
    try {
      const cachedPrograms = getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []);
      const updatedPrograms = cachedPrograms.map((p) =>
        p.id === oldId ? { ...p, id: newId, is_offline_pending: false } : p
      );
      saveSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, updatedPrograms);
    } catch (e) {
      console.warn("Failed to reconcile offline program ID in snapshot store:", e);
    }
  });
}

let isProcessingOutbox = false;

export async function getProtectedOutboxRecordIds(userId = getCachedOwnerId()) {
  const protectedIds = new Set();
  if (!userId) return protectedIds;
  try {
    const entries = await getOutboxEntries(userId);
    for (const item of entries) {
      try {
        const p = typeof item.payload_json === "string" ? JSON.parse(item.payload_json) : item.payload_json;
        const candidateIds = [
          p?.id,
          p?.record_id,
          p?.p_record_id,
          p?.p_patient_id,
          p?.patient_id,
          p?.p_program_id,
          p?.p_request_id,
          p?.source_inventory_id,
          p?.p_inventory_id,
          p?.inventory_id,
          p?.p_operation_id,
          p?.p_transaction_id,
        ];
        if (p?.p_operation_id) {
          candidateIds.push(`disp-${p.p_operation_id}`);
        }
        if (Array.isArray(p?.p_inventory_ids)) {
          candidateIds.push(...p.p_inventory_ids);
        }
        for (const cid of candidateIds) {
          if (cid) protectedIds.add(String(cid));
        }
      } catch (parseErr) {
        console.warn("Failed to inspect outbox entry payload for protected record IDs:", parseErr);
      }
    }
  } catch {
    // Outbox inspection unavailable — return protected IDs collected so far.
  }
  return protectedIds;
}

const OUTBOX_CONCURRENCY = 8;
const OUTBOX_SYNC_FLUSH_BATCH_SIZE = 25;

export function extractMutationDependencyKeys(payload, item) {
  const keys = new Set();
  if (!payload || typeof payload !== "object") return keys;

  const directFields = [
    payload.id,
    payload.record_id,
    payload.p_record_id,
    payload.p_patient_id,
    payload.patient_id,
    payload.p_program_id,
    payload.program_id,
    payload.p_request_id,
    payload.request_id,
    payload.p_dispensing_id,
    payload.source_inventory_id,
    payload.batch_id,
    payload.p_batch_id,
    payload.inventory_id,
    payload.p_inventory_id,
  ];
  for (const val of directFields) {
    if (val) keys.add(`ent:${val}`);
  }

  // Transaction identity: dispense_walk_in_idempotent stores p_operation_id as the
  // dispensing_transaction_id that void_dispensing_transaction later targets via p_transaction_id.
  const transactionFields = [
    payload.p_operation_id,
    payload.p_transaction_id,
    payload.dispensing_transaction_id,
    payload.p_dispensing_transaction_id,
  ];
  for (const val of transactionFields) {
    if (val) keys.add(`tx:${val}`);
  }

  if (Array.isArray(payload.p_inventory_ids)) {
    for (const invId of payload.p_inventory_ids) {
      if (invId) keys.add(`ent:${invId}`);
    }
  }

  const lineItems = [
    ...(Array.isArray(payload.p_items) ? payload.p_items : Array.isArray(payload.items) ? payload.items : []),
    ...(Array.isArray(payload.p_allocations) ? payload.p_allocations : []),
    ...(Array.isArray(payload.p_returns) ? payload.p_returns : []),
  ];
  if (lineItems.length > 0) {
    for (const line of lineItems) {
      if (!line || typeof line !== "object") continue;
      if (line.batch_id) keys.add(`ent:${line.batch_id}`);
      if (line.inventory_id) keys.add(`ent:${line.inventory_id}`);
      if (line.medicine_id) {
        keys.add(`med:${item?.facility_id || payload.p_facility_id || payload.facility_id || "global"}:${line.medicine_id}`);
      }
    }
  }

  if (payload.p_medicine_id || payload.medicine_id) {
    const medId = payload.p_medicine_id || payload.medicine_id;
    keys.add(`med:${item?.facility_id || payload.p_facility_id || payload.facility_id || "global"}:${medId}`);
  }

  return keys;
}

export async function processOutboxQueue() {
  if (isProcessingOutbox) return;
  isProcessingOutbox = true;

  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;

    let session = data?.session;
    if (!session?.user?.id && isCurrentNetworkOnline()) {
      try {
        session = await restoreSupabaseSessionIfAvailable();
      } catch (e) {
        console.warn("Outbox queue session restore warning:", e);
      }
    }

    const userId = session?.user?.id;
    if (!userId) return;

    // Option 1: Only process mutations for the active signed-in user (or unassigned items).
    // This guarantees that all RPCs and mutations are executed using the author's credentials,
    // preventing permission rejections and audit log corruption on shared devices
    // (e.g. BHW session rejecting CHO Pharmacist actions).
    const allPending = await getAllPendingMutations();
    const pending = allPending.filter((item) => !item.user_id || item.user_id === userId);
    if (!pending || pending.length === 0) {
      return;
    }

    const n = pending.length;
    const parsedPayloads = new Array(n);
    const inDegree = new Int32Array(n);
    const dependents = Array.from({ length: n }, () => []);
    const lastIndexByKey = new Map();

    for (let i = 0; i < n; i++) {
      const item = pending[i];
      let payload = null;
      try {
        payload = typeof item.payload_json === "string" ? JSON.parse(item.payload_json) : item.payload_json;
      } catch {
        payload = item.payload_json;
      }
      parsedPayloads[i] = payload;

      const depKeys = extractMutationDependencyKeys(payload, item);
      const predecessors = new Set();
      for (const key of depKeys) {
        const prevIdx = lastIndexByKey.get(key);
        if (prevIdx !== undefined && prevIdx !== i) {
          predecessors.add(prevIdx);
        }
        lastIndexByKey.set(key, i);
      }
      inDegree[i] = predecessors.size;
      for (const prevIdx of predecessors) {
        dependents[prevIdx].push(i);
      }
    }

    const readyQueue = [];
    let readyHead = 0;
    for (let i = 0; i < n; i++) {
      if (inDegree[i] === 0) readyQueue.push(i);
    }

    const failedEntityIds = new Set();
    let syncedIdsBuffer = [];
    let abortedByNetwork = false;
    let flushChain = Promise.resolve();

    const flushSyncedBuffer = (force = false) => {
      if (!force && syncedIdsBuffer.length < OUTBOX_SYNC_FLUSH_BATCH_SIZE) return Promise.resolve();
      if (syncedIdsBuffer.length === 0) return Promise.resolve();
      const batch = syncedIdsBuffer;
      syncedIdsBuffer = [];
      flushChain = flushChain.then(() => markMutationsSyncedBatch(batch, { notify: true }));
      return flushChain;
    };

    const executeOne = async (idx) => {
      const item = pending[idx];
      const payload = parsedPayloads[idx];
      try {
        if (payload instanceof SyntaxError) throw payload;

        const referencedParentId =
          payload?.p_patient_id ||
          payload?.patient_id ||
          payload?.p_program_id ||
          payload?.p_request_id ||
          payload?.source_inventory_id ||
          (payload?.p_transaction_id ? `tx:${payload.p_transaction_id}` : null) ||
          (item.mutation_type !== "INSERT" ? payload?.id : null);

        if (referencedParentId && failedEntityIds.has(String(referencedParentId))) {
          await markMutationFailed(
            item.id,
            `Skipped because upstream parent record (${referencedParentId}) failed to sync.`,
            "FAILED",
            { notify: false }
          );
          return;
        }

        let res;
        if (item.mutation_type === "RPC") {
          res = await supabase.rpc(item.target, payload);
        } else if (item.mutation_type === "INSERT") {
          res = await supabase.from(item.target).insert(payload);
        } else if (item.mutation_type === "UPDATE") {
          if (payload.id && payload.values) {
            res = await supabase.from(item.target).update(payload.values).eq("id", payload.id).select("id");
          } else if (payload.id) {
            const { id, ...values } = payload;
            res = await supabase.from(item.target).update(values).eq("id", id).select("id");
          } else {
            throw new Error(
              `Refusing to run an UPDATE on "${item.target}" without a record id (would affect every row).`
            );
          }

          // Scenario 3 Recovery: If an offline UPDATE targeted a patient or threshold row
          // that was hard-deleted in the cloud, reconstruct and upsert the full local record
          // so the offline user's edits are preserved rather than lost.
          if (!res?.error && (!res?.data || res.data.length === 0) && payload?.id) {
            if (item.target === "patients" || item.target === "facility_medicine_thresholds") {
              const snapshotKey =
                item.target === "patients" ? STORAGE_KEYS.PATIENTS : STORAGE_KEYS.THRESHOLDS;
              const localRows = getSnapshot(snapshotKey, []);
              let localMatch = Array.isArray(localRows)
                ? localRows.find((r) => String(r?.id) === String(payload.id))
                : null;
              if (!localMatch && isTauriEnvironment()) {
                try {
                  const db = await getSqliteDb();
                  const rows =
                    item.target === "patients"
                      ? await db.select("SELECT data_json FROM patients WHERE id = ? LIMIT 1", [payload.id])
                      : await db.select(
                          "SELECT facility_id, medicine_id, threshold, is_custom, updated_at FROM facility_medicine_thresholds WHERE id = ? LIMIT 1",
                          [payload.id]
                        );
                  if (rows?.[0]?.data_json) {
                    localMatch = JSON.parse(rows[0].data_json);
                  } else if (rows?.[0]) {
                    localMatch = { id: payload.id, ...rows[0] };
                  }
                } catch {
                  // SQLite fallback read failed during conflict reconstruction — ignore.
                }
              }
              if (localMatch) {
                const {
                  facility: _facility,
                  registered_by_user: _registeredByUser,
                  registered_by: registeredByValue,
                  ...cleanColumns
                } = localMatch;
                if (registeredByValue !== undefined) {
                  // Hydrated snapshots embed registered_by as a profile object; the column is a UUID.
                  cleanColumns.registered_by =
                    registeredByValue && typeof registeredByValue === "object"
                      ? registeredByValue.id || null
                      : registeredByValue;
                }
                const updateValues = payload.values ? payload.values : payload;
                const reconstructed = { ...cleanColumns, ...updateValues, id: payload.id };
                const upsertRes = await supabase.from(item.target).upsert(reconstructed).select("id");
                if (!upsertRes.error && upsertRes.data?.length > 0) {
                  res = upsertRes;
                }
              }
            }
          }
        } else if (item.mutation_type === "DELETE") {
          res = await supabase.from(item.target).delete().eq("id", payload.id || payload).select("id");
        } else {
          throw new Error(`Unsupported mutation type: ${item.mutation_type}`);
        }

        if (res?.error) {
          if (item.mutation_type === "INSERT" && (res.error.code === "23505" || String(res.error.message || "").toLowerCase().includes("duplicate key"))) {
            syncedIdsBuffer.push(item.id);
            await flushSyncedBuffer(false);
            return;
          }
          if (item.target === "notifications" && (res.error.code === "42501" || String(res.error.message || "").toLowerCase().includes("row-level security") || String(res.error.message || "").toLowerCase().includes("permission"))) {
            console.warn(`Notifications insert skipped due to RLS permissions for user ${userId}, auto-dismissing.`);
            await dismissMutation(item.id, item.user_id || userId);
            return;
          }
          throw res.error;
        }
        assertMutationAffectedRow(item.mutation_type, payload, res?.data, item.target);
        syncedIdsBuffer.push(item.id);
        await flushSyncedBuffer(false);
      } catch (err) {
        if (item.mutation_type === "INSERT" && (err?.code === "23505" || String(err?.message || "").toLowerCase().includes("duplicate key"))) {
          syncedIdsBuffer.push(item.id);
          await flushSyncedBuffer(false);
          return;
        }
        if (item.target === "notifications" && (err?.code === "42501" || String(err?.message || "").toLowerCase().includes("row-level security") || String(err?.message || "").toLowerCase().includes("permission"))) {
          console.warn(`Notifications insert skipped due to RLS permissions, auto-dismissing.`);
          await dismissMutation(item.id, item.user_id || userId);
          return;
        }
        console.warn(`Outbox replay failed for mutation ${item.id}:`, err);
        const failureStatus = getMutationFailureStatus(err);
        try {
          const entityId = payload?.id || payload?.p_program_id || payload?.p_request_id;
          if (entityId && failureStatus === "FAILED") {
            failedEntityIds.add(String(entityId));
          }
          if (payload?.p_operation_id && failureStatus === "FAILED") {
            failedEntityIds.add(`tx:${payload.p_operation_id}`);
          }
        } catch (sqliteErr) {
      console.warn("Failed to count SQLite pending outbox mutations:", sqliteErr);
    }
        await markMutationFailed(item.id, err?.message || String(err), failureStatus, { notify: false });
        if (failureStatus === "PENDING") {
          abortedByNetwork = true;
        }
      }
    };

    const active = new Set();
    while (!abortedByNetwork && (readyHead < readyQueue.length || active.size > 0)) {
      while (!abortedByNetwork && readyHead < readyQueue.length && active.size < OUTBOX_CONCURRENCY) {
        const idx = readyQueue[readyHead++];
        const task = executeOne(idx).then(() => {
          active.delete(task);
          for (const depIdx of dependents[idx]) {
            inDegree[depIdx] -= 1;
            if (inDegree[depIdx] === 0) {
              readyQueue.push(depIdx);
            }
          }
        });
        active.add(task);
      }
      if (active.size > 0) {
        await Promise.race(active);
      }
    }

    if (active.size > 0) {
      await Promise.allSettled(active);
    }
    await flushSyncedBuffer(true);
    await flushChain;
    await refreshPendingCount({ notifyOutbox: true });
  } finally {
    isProcessingOutbox = false;
  }
}
