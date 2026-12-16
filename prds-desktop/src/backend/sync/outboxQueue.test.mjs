import assert from "node:assert/strict";
import test from "node:test";

import {
  assertMutationAffectedRow,
  enqueueMutation,
  extractMutationDependencyKeys,
  createOfflineInsertPayload,
  filterMutationsForUser,
  getFailedMutationCount,
  getPendingMutations,
  isRetiredTransferMutation,
  markMutationsSyncedBatch,
  mergeMutationQueues,
  refreshPendingCount,
  retryFailedMutations,
  subscribeOutboxQueue,
  subscribeQueueCount,
} from "./outboxQueue.js";

test("outbox queue merge retains local-only entries and reconciles duplicate statuses", () => {
  const sqlite = [
    { id: "shared-pending", status: "PENDING", user_id: "user-1", payload_json: "{}" },
    { id: "local-terminal", status: "PENDING", user_id: "user-1" },
  ];
  const local = [
    { id: "local-only", status: "PENDING", user_id: "user-1" },
    { id: "shared-pending", status: "FAILED", user_id: "user-1", error_message: "Rejected" },
    { id: "local-terminal", status: "SYNCED", user_id: "user-1" },
  ];

  assert.deepEqual(
    mergeMutationQueues(sqlite, local).map(({ id, status }) => ({ id, status })),
    [
      { id: "shared-pending", status: "FAILED" },
      { id: "local-terminal", status: "SYNCED" },
      { id: "local-only", status: "PENDING" },
    ]
  );
});

test("queued row mutations fail when the target ID does not exist", () => {
  assert.throws(
    () => assertMutationAffectedRow("UPDATE", { id: "missing-id" }, [], "patients"),
    /found no patients row with id missing-id/
  );
  assert.throws(
    () => assertMutationAffectedRow("DELETE", { id: "missing-id" }, [], "inventory"),
    /found no inventory row with id missing-id/
  );
  assert.doesNotThrow(() => assertMutationAffectedRow("UPDATE", { id: "known-id" }, [{ id: "known-id" }], "patients"));
});

test("offline insert payload keeps one database-valid ID for later queued edits", () => {
  const payload = createOfflineInsertPayload({ first_name: "Maria" });

  assert.match(payload.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.deepEqual(payload, { id: payload.id, first_name: "Maria" });
});

test("enqueueMutation rejects mutations without its canonical contract", async () => {
  await assert.rejects(
    enqueueMutation({
      type: "INSERT",
      table: "patients",
      payload: { first_name: "Maria" },
    }),
    /mutationType and target are required/
  );

  await assert.rejects(
    enqueueMutation({
      mutationType: "UPSERT",
      target: "patients",
      payload: { first_name: "Maria" },
    }),
    /Unsupported mutation type/
  );
});

test("getFailedMutationCount includes terminal local queue failures", async () => {
  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "failed-1", user_id: "user-1", status: "FAILED" },
      { id: "pending-1", user_id: "user-1", status: "PENDING" },
      { id: "other-user-failed", user_id: "user-2", status: "FAILED" },
    ])],
  ]);

  try {
    globalThis.localStorage = {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, value),
      get length() { return stored.size; },
      key: (index) => [...stored.keys()][index] || null,
    };

    assert.equal(await getFailedMutationCount(), 1);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("retired stock transfer mutations are discarded from the local outbox", async () => {
  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "failed-transfer", user_id: "user-1", status: "FAILED", target: "stock_transfers" },
      { id: "failed-rpc", user_id: "user-1", status: "FAILED", target: "submit_bhw_stock_transfer_request" },
      { id: "failed-inventory", user_id: "user-1", status: "FAILED", target: "inventory" },
    ])],
  ]);

  try {
    globalThis.localStorage = {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, value),
      get length() { return stored.size; },
      key: (index) => [...stored.keys()][index] || null,
    };

    assert.equal(isRetiredTransferMutation({ target: "stock_transfer_items" }), true);
    assert.equal(isRetiredTransferMutation({ target: "inventory" }), false);
    assert.equal(await getFailedMutationCount(), 1);
    assert.deepEqual(
      JSON.parse(stored.get("prds_offline_outbox_queue")).map((item) => item.id),
      ["failed-inventory"]
    );
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("queued mutations are visible only to their owning user", () => {
  const queue = [
    { id: "owned", user_id: "user-1", status: "PENDING" },
    { id: "other", user_id: "user-2", status: "PENDING" },
    { id: "legacy", user_id: null, status: "PENDING" },
  ];

  assert.deepEqual(filterMutationsForUser(queue, "user-1"), [queue[0]]);
  assert.deepEqual(filterMutationsForUser(queue, null), []);
});

test("pending queue reads exclude records owned by other users", async () => {
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => key === "prds_offline_outbox_queue"
      ? JSON.stringify([
          { id: "owned", user_id: "user-1", status: "PENDING" },
          { id: "other", user_id: "user-2", status: "PENDING" },
          { id: "legacy", user_id: null, status: "PENDING" },
        ])
      : null,
    setItem: () => {},
  };

  try {
    assert.deepEqual(
      await getPendingMutations("user-1"),
      [{ id: "owned", user_id: "user-1", status: "PENDING" }]
    );
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("retryFailedMutations requeues only the signed-in user's failed work", async () => {
  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "mine", user_id: "user-1", status: "FAILED", error_message: "network" },
      { id: "other", user_id: "user-2", status: "FAILED", error_message: "network" },
    ])],
  ]);
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
  };

  try {
    assert.equal(await retryFailedMutations(), 1);
    const queue = JSON.parse(stored.get("prds_offline_outbox_queue"));
    assert.equal(queue[0].status, "PENDING");
    assert.equal(queue[0].error_message, null);
    assert.equal(queue[1].status, "FAILED");
    assert.equal(await getFailedMutationCount(), 0);
    assert.equal((await getPendingMutations()).length, 1);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("new offline mutations require a signed-in owner", async () => {
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };

  try {
    await assert.rejects(
      enqueueMutation({
        mutationType: "INSERT",
        target: "patients",
        payload: { first_name: "Maria" },
      }),
      /active signed-in user is required/
    );
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("getOutboxEntries, retryMutation, and dismissMutation manage individual outbox items", async () => {
  const { dismissMutation, getOutboxEntries, retryMutation } = await import("./outboxQueue.js");

  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "item-1", user_id: "user-1", status: "PENDING", target: "patients", created_at: "2026-09-28T10:00:00Z" },
      { id: "item-2", user_id: "user-1", status: "FAILED", target: "medicine_dispensing", error_message: "Expired batch", created_at: "2026-09-28T11:00:00Z" },
      { id: "item-3", user_id: "user-2", status: "PENDING", target: "inventory", created_at: "2026-09-28T12:00:00Z" },
    ])],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    get length() { return stored.size; },
    key: (index) => [...stored.keys()][index] || null,
  };

  try {
    // 1. Get entries for user-1 (sorted desc by created_at)
    const entries = await getOutboxEntries("user-1");
    assert.equal(entries.length, 2);
    assert.equal(entries[0].id, "item-2");
    assert.equal(entries[1].id, "item-1");

    // 2. Retry item-2 (changes status to PENDING and clears error)
    const retryResult = await retryMutation("item-2", "user-1");
    assert.equal(retryResult, true);
    const updatedEntries = await getOutboxEntries("user-1");
    const item2 = updatedEntries.find((e) => e.id === "item-2");
    assert.equal(item2.status, "PENDING");
    assert.equal(item2.error_message, null);

    // 3. Dismiss item-1 (removes from queue)
    const dismissResult = await dismissMutation("item-1", "user-1");
    assert.equal(dismissResult, true);
    const remainingEntries = await getOutboxEntries("user-1");
    assert.equal(remainingEntries.length, 1);
    assert.equal(remainingEntries[0].id, "item-2");
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("getAllPendingMutations returns all pending mutations across users while getPendingMutations isolates by user", async () => {
  const { getAllPendingMutations, getPendingMutations } = await import("./outboxQueue.js");

  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "p1-user1", user_id: "user-1", status: "PENDING", target: "patients", created_at: "2026-09-28T10:00:00Z" },
      { id: "p2-user2", user_id: "user-2", status: "PENDING", target: "patients", created_at: "2026-09-28T10:05:00Z" },
      { id: "f1-user1", user_id: "user-1", status: "FAILED", target: "patients", created_at: "2026-09-28T10:10:00Z" },
      { id: "s1-user2", user_id: "user-2", status: "SYNCED", target: "patients", created_at: "2026-09-28T10:15:00Z" },
    ])],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    get length() { return stored.size; },
    key: (index) => [...stored.keys()][index] || null,
  };

  try {
    const user1Pending = await getPendingMutations("user-1");
    assert.equal(user1Pending.length, 1);
    assert.equal(user1Pending[0].id, "p1-user1");

    const user2Pending = await getPendingMutations("user-2");
    assert.equal(user2Pending.length, 1);
    assert.equal(user2Pending[0].id, "p2-user2");

    const allPending = await getAllPendingMutations();
    assert.equal(allPending.length, 2);
    assert.deepEqual(allPending.map((item) => item.id), ["p1-user1", "p2-user2"]);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("user queue isolation ensures BHW session never sees or reprocesses CHO mutations", async () => {
  const { getPendingMutations, getOutboxEntries } = await import("./outboxQueue.js");

  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "bhw-user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "bhw-user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "cho-mut-1", user_id: "cho-user-1", status: "PENDING", target: "save_other_program", created_at: "2026-11-02T10:00:00Z" },
      { id: "bhw-mut-1", user_id: "bhw-user-1", status: "PENDING", target: "medicine_dispensing", created_at: "2026-11-02T10:05:00Z" },
    ])],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    get length() { return stored.size; },
    key: (index) => [...stored.keys()][index] || null,
  };

  try {
    // When BHW is logged in:
    const bhwPending = await getPendingMutations("bhw-user-1");
    assert.equal(bhwPending.length, 1);
    assert.equal(bhwPending[0].id, "bhw-mut-1");

    const bhwOutbox = await getOutboxEntries("bhw-user-1");
    assert.equal(bhwOutbox.length, 1);
    assert.equal(bhwOutbox[0].id, "bhw-mut-1");

    // CHO pending items are isolated and never returned for BHW:
    const choPendingForBhw = bhwPending.filter((item) => item.user_id === "cho-user-1");
    assert.equal(choPendingForBhw.length, 0);

    // When CHO is logged in:
    const choPending = await getPendingMutations("cho-user-1");
    assert.equal(choPending.length, 1);
    assert.equal(choPending[0].id, "cho-mut-1");
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("mergeMutationQueues normalizes space-separated SQLite created_at timestamps to ISO-8601 for deterministic FIFO order", () => {
  const sqlite = [
    { id: "sqlite-earlier", status: "PENDING", user_id: "user-1", created_at: "2026-11-15 08:00:00", payload_json: "{}" },
  ];
  const local = [
    { id: "local-later", status: "PENDING", user_id: "user-1", created_at: "2026-11-15T08:05:00.000Z", payload: {} },
  ];

  const merged = mergeMutationQueues(sqlite, local);
  assert.equal(merged[0].created_at, "2026-11-15T08:00:00Z");
});

test("getProtectedOutboxRecordIds extracts entity IDs from PENDING and FAILED mutations to prevent premature tombstone eviction", async () => {
  const { getProtectedOutboxRecordIds } = await import("./outboxQueue.js");

  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      {
        id: "mut-1",
        user_id: "user-1",
        status: "PENDING",
        target: "patients",
        payload_json: JSON.stringify({ id: "pat-offline-edit-1", values: { contact_number: "09171234567" } }),
        created_at: "2026-11-15T10:00:00Z",
      },
      {
        id: "mut-2",
        user_id: "user-1",
        status: "FAILED",
        target: "facility_medicine_thresholds",
        payload_json: JSON.stringify({ record_id: "thresh-failed-2", min_threshold: 50 }),
        created_at: "2026-11-15T10:05:00Z",
      },
      {
        id: "mut-3",
        user_id: "user-1",
        status: "SYNCED",
        target: "patients",
        payload_json: JSON.stringify({ id: "pat-already-synced-3" }),
        created_at: "2026-11-15T10:10:00Z",
      },
    ])],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    get length() { return stored.size; },
    key: (index) => [...stored.keys()][index] || null,
  };

  try {
    const protectedIds = await getProtectedOutboxRecordIds("user-1");
    assert.equal(protectedIds.has("pat-offline-edit-1"), true);
    assert.equal(protectedIds.has("thresh-failed-2"), true);
    assert.equal(protectedIds.has("pat-already-synced-3"), false);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("refreshPendingCount does not trigger outbox queue subscribers by default (prevents badge feedback loops)", async () => {
  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-1" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-1" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      {
        id: "mut-pending-1",
        user_id: "user-1",
        status: "PENDING",
        target: "patients",
        payload_json: JSON.stringify({ id: "p-1" }),
        created_at: "2026-11-15T10:00:00Z",
      },
    ])],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    get length() { return stored.size; },
    key: (index) => [...stored.keys()][index] || null,
  };

  const countValues = [];
  let outboxNotified = 0;
  const unsubCount = subscribeQueueCount((value) => {
    countValues.push(value);
  });
  const unsubOutbox = subscribeOutboxQueue(() => {
    outboxNotified += 1;
  });

  try {
    const count = await refreshPendingCount();
    assert.equal(count, 1);
    assert.equal(countValues[countValues.length - 1], 1);
    assert.equal(outboxNotified, 0);
  } finally {
    unsubCount();
    unsubOutbox();
    globalThis.localStorage = originalStorage;
  }
});

test("extractMutationDependencyKeys groups linked entity/batch operations while leaving unrelated entities independent", () => {
  const keysA = extractMutationDependencyKeys({ medicine_id: "med-1", batch_id: "b-1" }, { target: "inventory" });
  const keysB = extractMutationDependencyKeys({ p_medicine_id: "med-1", id: "disp-99" }, { target: "dispensing" });
  const keysC = extractMutationDependencyKeys({ medicine_id: "med-2", id: "inv-2" }, { target: "inventory" });

  assert.equal(keysA.has("med:global:med-1"), true);
  assert.equal(keysB.has("med:global:med-1"), true);
  assert.equal([...keysA].some((k) => keysB.has(k)), true);
  assert.equal([...keysC].some((k) => keysA.has(k)), false);
});

test("crash-safe SYNCED tombstones suppress stale SQLite PENDING rows and markMutationsSyncedBatch clears queue cleanly", async () => {
  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-crash-1" })],
    [
      "prds_offline_outbox_queue",
      JSON.stringify([
        { id: "mut-1", user_id: "user-crash-1", status: "PENDING", target: "patients" },
        { id: "mut-2", user_id: "user-crash-1", status: "PENDING", target: "patients" },
      ]),
    ],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, val) => stored.set(key, String(val)),
    removeItem: (key) => stored.delete(key),
    get length() { return stored.size; },
    key: (idx) => [...stored.keys()][idx] ?? null,
  };

  try {
    await markMutationsSyncedBatch(["mut-1"]);
    const remainingPending = await getPendingMutations();
    assert.deepEqual(
      remainingPending.map((m) => m.id),
      ["mut-2"]
    );

    // Even if SQLite still had mut-1 as PENDING before crash recovery, a SYNCED local tombstone prevents resurrection
    const merged = mergeMutationQueues(
      [
        { id: "mut-1", user_id: "user-crash-1", status: "PENDING", target: "patients" },
        { id: "mut-2", user_id: "user-crash-1", status: "PENDING", target: "patients" },
      ],
      [{ id: "mut-1", user_id: "user-crash-1", status: "SYNCED" }]
    );
    assert.equal(merged.find((m) => m.id === "mut-1")?.status, "SYNCED");
    assert.equal(merged.find((m) => m.id === "mut-2")?.status, "PENDING");
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("getOutboxSummaryByOwnership separates current user queued changes from other shared-terminal users", async () => {
  const { getOutboxSummaryByOwnership } = await import("./outboxQueue.js");

  const originalStorage = globalThis.localStorage;
  const stored = new Map([
    ["prds_desktop_user_session", JSON.stringify({ id: "user-a" })],
    ["prds_desktop_user_profile", JSON.stringify({ id: "user-a" })],
    ["prds_offline_outbox_queue", JSON.stringify([
      { id: "m-1", user_id: "user-a", status: "PENDING", target: "patients", payload_json: "{}" },
      { id: "m-2", user_id: "user-a", status: "FAILED", target: "inventory", payload_json: "{}" },
      { id: "m-3", user_id: "user-b", status: "PENDING", target: "dispensing", payload_json: "{}" },
      { id: "m-4", user_id: "user-b", status: "PENDING", target: "requests", payload_json: "{}" },
      { id: "m-5", user_id: "user-c", status: "FAILED", target: "patients", payload_json: "{}" },
      { id: "m-6", user_id: "user-b", status: "SYNCED", target: "patients", payload_json: "{}" },
    ])],
  ]);

  globalThis.localStorage = {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    get length() { return stored.size; },
    key: (index) => [...stored.keys()][index] || null,
  };

  try {
    const summary = await getOutboxSummaryByOwnership("user-a");
    assert.deepEqual(summary, {
      ownPendingCount: 1,
      ownFailedCount: 1,
      otherPendingCount: 2,
      otherFailedCount: 1,
    });

    const { getOtherUsersOutboxEntries, dismissOtherUserMutation } = await import("./outboxQueue.js");
    const otherEntries = await getOtherUsersOutboxEntries("user-a");
    assert.deepEqual(
      otherEntries.map((entry) => entry.id),
      ["m-3", "m-4", "m-5"]
    );

    await dismissOtherUserMutation("m-3");
    const afterDismiss = await getOtherUsersOutboxEntries("user-a");
    assert.deepEqual(
      afterDismiss.map((entry) => entry.id),
      ["m-4", "m-5"]
    );
  } finally {
    globalThis.localStorage = originalStorage;
  }
});




