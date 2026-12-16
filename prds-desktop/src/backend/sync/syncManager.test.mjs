import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("patient snapshot uses the database date_of_birth column", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");

  assert.match(source, /suffix, date_of_birth, gender/);
  assert.doesNotMatch(source, /suffix, birth_date, gender/);
});

test("dispensing snapshot keeps the actual facility and dispenser", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");

  assert.match(source, /dispenser:profiles!medicine_dispensing_dispensed_by_fkey/);
  assert.match(source, /dispensing_facility:facilities!medicine_dispensing_facility_id_fkey/);
  assert.match(source, /referred_facility:facilities!medicine_dispensing_referred_facility_id_fkey/);
});

test("history snapshots paginate without fixed row caps", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");
  const historySources = [
    'from("inventory")',
    'from("medicine_requests")',
    'from("medicine_dispensing")',
    'from("forecasting")',
    'from("activity_logs")',
  ];

  for (const table of historySources) {
    const start = source.indexOf(table);
    const end = source.indexOf("// ", start + table.length);
    const query = source.slice(start, end === -1 ? undefined : end);
    assert.ok(query.includes(".order(\"id\""), `${table} should have a stable tie-breaker`);
    assert.ok(!query.includes(".limit("), `${table} should not have a hard row cap`);
  }
  assert.equal((source.match(/fetchAllRows\(\(\) =>/g) || []).length, 10);
});

test("sync reports remaining pending work and retries terminal failures only on manual sync", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");
  const badge = await readFile(new URL("../../frontend/components/common/SyncStatusBadge.jsx", import.meta.url), "utf8");
  const outboxModal = await readFile(new URL("../../frontend/components/layout/SyncOutboxModal.jsx", import.meta.url), "utf8");

  assert.match(source, /getPendingMutations/);
  assert.match(source, /still waiting to sync/);
  assert.match(source, /retryFailedMutations/);
  assert.match(source, /setInterval/);
  assert.match(badge, /<SyncOutboxModal/);
  assert.match(outboxModal, /syncAllData\(\{ retryFailed: true \}\)/);
});

test("sync requires a cached owner and rejects results after a session change", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");

  assert.match(source, /const syncUserId = getCachedUserSession\(\)\.user\?\.id/);
  assert.match(source, /if \(!syncUserId\)/);
  assert.match(source, /const syncRevision = getSnapshotRevision\(\)/);
  assert.match(source, /if \(!isCurrentSession\(\)\)/);
});

test("native snapshot writes serialize without pooled manual transactions", async () => {
  const [managerSource, sqliteSource] = await Promise.all([
    readFile(new URL("./syncManager.js", import.meta.url), "utf8"),
    readFile(new URL("../database/sqliteClient.js", import.meta.url), "utf8"),
  ]);

  assert.match(managerSource, /await initSqliteSchema\(\)/);
  assert.match(sqliteSource, /if \(initializationPromise\)/);
  assert.doesNotMatch(`${managerSource}\n${sqliteSource}`, /db\.execute\("(?:BEGIN|COMMIT|ROLLBACK)"\)/);
});

test("batchInsertOrReplace batches rows into chunked multi-row statements", async () => {
  const { batchInsertOrReplace } = await import("../database/sqliteClient.js");

  const executions = [];
  const mockDb = {
    execute: async (sql, params) => {
      executions.push({ sql, params });
      return { rowsAffected: params.length / 2 };
    },
  };

  const columns = ["id", "name"];
  const rows = [
    ["1", "Item 1"],
    ["2", "Item 2"],
    ["3", "Item 3"],
    ["4", "Item 4"],
    ["5", "Item 5"],
  ];

  // Batch with chunkSize = 2 (produces 3 chunks: 2, 2, 1)
  await batchInsertOrReplace(mockDb, "test_table", columns, rows, 2);

  assert.equal(executions.length, 3);
  assert.equal(executions[0].sql, "INSERT OR REPLACE INTO test_table (id, name) VALUES (?, ?), (?, ?)");
  assert.deepEqual(executions[0].params, ["1", "Item 1", "2", "Item 2"]);
  assert.equal(executions[1].sql, "INSERT OR REPLACE INTO test_table (id, name) VALUES (?, ?), (?, ?)");
  assert.deepEqual(executions[1].params, ["3", "Item 3", "4", "Item 4"]);
  assert.equal(executions[2].sql, "INSERT OR REPLACE INTO test_table (id, name) VALUES (?, ?)");
  assert.deepEqual(executions[2].params, ["5", "Item 5"]);
});

test("batchDeleteByIds chunks deletions by ID within parameter limits", async () => {
  const { batchDeleteByIds } = await import("../database/sqliteClient.js");

  const executions = [];
  const mockDb = {
    execute: async (sql, params) => {
      executions.push({ sql, params });
      return { rowsAffected: params.length };
    },
  };

  const ids = ["id-1", "id-2", "id-3", "id-4", "id-5"];

  // Batch with chunkSize = 2 (produces 3 chunks: 2, 2, 1)
  await batchDeleteByIds(mockDb, "medicines", ids, 2);

  assert.equal(executions.length, 3);
  assert.equal(executions[0].sql, "DELETE FROM medicines WHERE id IN (?, ?)");
  assert.deepEqual(executions[0].params, ["id-1", "id-2"]);
  assert.equal(executions[1].sql, "DELETE FROM medicines WHERE id IN (?, ?)");
  assert.deepEqual(executions[1].params, ["id-3", "id-4"]);
  assert.equal(executions[2].sql, "DELETE FROM medicines WHERE id IN (?)");
  assert.deepEqual(executions[2].params, ["id-5"]);
});

test("syncManager includes delta watermark query, deleted_items_log, and stock deficit audits", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");

  assert.match(source, /getSafeWatermarkWindow/);
  assert.match(source, /getDatasetSyncWatermark/);
  assert.match(source, /setDatasetSyncWatermark/);
  assert.match(source, /deleted_items_log/);
  assert.match(source, /stock_deficit_audits/);
  assert.match(source, /forceFullSync/);
  assert.match(source, /mergeSnapshotDelta/);
});

test("sqliteClient exports watermark functions and defines stock_deficit_audits schema", async () => {
  const sqlite = await import("../database/sqliteClient.js");

  assert.equal(typeof sqlite.getDatasetSyncWatermark, "function");
  assert.equal(typeof sqlite.setDatasetSyncWatermark, "function");
  assert.equal(typeof sqlite.clearAllSyncWatermarks, "function");
  assert.equal(typeof sqlite.batchDeleteByIds, "function");

  const source = await readFile(new URL("../database/sqliteClient.js", import.meta.url), "utf8");
  assert.match(source, /CREATE TABLE IF NOT EXISTS stock_deficit_audits/);
  assert.match(source, /idx_stock_deficit_facility/);
  assert.match(source, /idx_stock_deficit_status/);
  assert.match(source, /PRAGMA journal_mode = WAL/);
});

test("syncManager initializes watermarks on full sync and enables optional sync tables", async () => {
  const source = await readFile(new URL("./syncManager.js", import.meta.url), "utf8");

  assert.match(source, /const unsupportedOptionalTables = new Set\(\)/);
  const wmStart = source.indexOf("const updateWatermarkIfSuccess =");
  const wmBlock = source.slice(wmStart, wmStart + 450);
  assert.doesNotMatch(wmBlock, /usedWatermark !== null/);
  assert.match(wmBlock, /setDatasetSyncWatermark\(datasetName, effectiveWatermarkIso/);
});

test("syncAllData aborts cloud pull when pending outbox mutations fail to drain", async () => {
  const { syncAllData } = await import("./syncManager.js");
  const { supabase, supabaseAuth } = await import("../client/supabase.js");
  const { setNetworkOnlineState } = await import("./networkStatus.js");

  const originalStorage = globalThis.localStorage;
  const originalGetSession = supabaseAuth.auth.getSession;
  const originalFrom = supabase.from;
  const originalRpc = supabase.rpc;

  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "usr-sync-1", email: "bhw@naga.gov.ph" })],
    [
      "prds_offline_outbox_queue",
      JSON.stringify([
        {
          id: "mut-pending-1",
          user_id: "usr-sync-1",
          status: "PENDING",
          mutation_type: "RPC",
          target: "dispense_walk_in",
          payload_json: JSON.stringify({ p_operation_id: "op-1" }),
          retry_count: 0,
          created_at: "2026-11-15T10:00:00Z",
        },
      ]),
    ],
  ]);

  let fromCalled = false;
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, val) => stored.set(key, String(val)),
    removeItem: (key) => stored.delete(key),
    get length() { return stored.size; },
    key: (idx) => [...stored.keys()][idx] ?? null,
  };

  setNetworkOnlineState(true);
  supabaseAuth.auth.getSession = async () => ({
    data: {
      session: {
        access_token: "valid-jwt",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "usr-sync-1" },
      },
    },
    error: null,
  });
  supabase.rpc = async () => {
    throw new TypeError("Failed to fetch");
  };
  supabase.from = () => {
    fromCalled = true;
    throw new Error("syncAllData must not pull cloud tables while outbox is non-empty");
  };

  try {
    const result = await syncAllData();
    assert.equal(result, false);
    assert.equal(fromCalled, false);
  } finally {
    setNetworkOnlineState(true);
    supabaseAuth.auth.getSession = originalGetSession;
    supabase.from = originalFrom;
    supabase.rpc = originalRpc;
    globalThis.localStorage = originalStorage;
  }
});

