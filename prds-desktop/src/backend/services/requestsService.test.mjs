import test from "node:test";
import assert from "node:assert/strict";

const mockStorage = new Map();
if (!globalThis.localStorage) {
  globalThis.localStorage = {
    getItem: (k) => (mockStorage.has(k) ? mockStorage.get(k) : null),
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
    clear: () => mockStorage.clear(),
  };
}

import { saveSnapshot, saveUserSession, STORAGE_KEYS } from "../database/snapshotStore.js";
import { setNetworkOnlineState } from "../sync/networkStatus.js";
import { getPendingMutations, refreshPendingCount } from "../sync/outboxQueue.js";
import { supabase } from "../client/supabase.js";
import {
  confirmRequestReceived,
  getChoInventoryMedicines,
  reviewMedicineRequest,
} from "./requestsService.js";

test("getChoInventoryMedicines reserves only PENDING requests in offline cache", async () => {
  setNetworkOnlineState(false);
  saveUserSession(
    { id: "user-bhw-1", email: "bhw@naga.gov.ph" },
    { id: "user-bhw-1", role: "BHW", facility_id: "fac-bhw-1" }
  );

  saveSnapshot(STORAGE_KEYS.FACILITIES, [
    { id: "fac-cho", facility_type: "CHO", status: "ACTIVE", facility_name: "City Health Office" },
    { id: "fac-bhw-1", facility_type: "HEALTH_CENTER", status: "ACTIVE", facility_name: "BHC" },
  ]);
  saveSnapshot(STORAGE_KEYS.MEDICINES, [
    { id: "med-amox", generic_name: "Amoxicillin", dosage: "500mg", unit_of_measure: "capsule" },
  ]);
  saveSnapshot(STORAGE_KEYS.INVENTORY, [
    {
      id: "inv-cho-1",
      facility_id: "fac-cho",
      medicine_id: "med-amox",
      quantity: 100,
      expiration_date: "2029-12-31",
      status: "ACTIVE",
    },
  ]);
  saveSnapshot(STORAGE_KEYS.REQUESTS, [
    {
      id: "req-pending",
      status: "PENDING",
      items: [{ medicine_id: "med-amox", quantity: 30 }],
    },
    {
      id: "req-approved",
      status: "APPROVED",
      items: [{ medicine_id: "med-amox", quantity: 40 }],
    },
    {
      id: "req-rejected",
      status: "REJECTED",
      items: [{ medicine_id: "med-amox", quantity: 20 }],
    },
  ]);

  const medicines = await getChoInventoryMedicines();
  assert.equal(medicines.length, 1);
  assert.equal(medicines[0].physical_quantity, 100);
  assert.equal(medicines[0].reserved_quantity, 30);
  assert.equal(medicines[0].available_quantity, 70);
});

test("getChoInventoryMedicines excludes inactive/return batches and deducts active other_programs allocations", async () => {
  setNetworkOnlineState(false);
  saveUserSession(
    { id: "user-bhw-2", email: "bhw2@naga.gov.ph" },
    { id: "user-bhw-2", role: "BHW", facility_id: "fac-bhw-2" }
  );

  saveSnapshot(STORAGE_KEYS.FACILITIES, [
    { id: "fac-cho", facility_type: "CHO", status: "ACTIVE", facility_name: "City Health Office" },
  ]);
  saveSnapshot(STORAGE_KEYS.MEDICINES, [
    { id: "med-para", generic_name: "Paracetamol", dosage: "500mg", unit_of_measure: "tablet" },
  ]);
  saveSnapshot(STORAGE_KEYS.INVENTORY, [
    {
      id: "inv-cho-active",
      facility_id: "fac-cho",
      medicine_id: "med-para",
      quantity: 100,
      expiration_date: "2029-12-31",
      status: "ACTIVE",
    },
    {
      id: "inv-cho-return",
      facility_id: "fac-cho",
      medicine_id: "med-para",
      quantity: 50,
      expiration_date: "2029-12-31",
      status: "ACTIVE",
      intake_type: "RETURN",
    },
    {
      id: "inv-cho-disposed",
      facility_id: "fac-cho",
      medicine_id: "med-para",
      quantity: 40,
      expiration_date: "2029-12-31",
      status: "DISPOSED",
    },
  ]);
  saveSnapshot(STORAGE_KEYS.REQUESTS, []);
  saveSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, [
    {
      id: "prog-ongoing",
      status: "ONGOING",
      program_medicines: [{ medicine_id: "med-para", quantity_allocated: 25 }],
    },
    {
      id: "prog-completed",
      status: "COMPLETED",
      program_medicines: [{ medicine_id: "med-para", quantity_allocated: 60 }],
    },
  ]);

  const medicines = await getChoInventoryMedicines();
  assert.equal(medicines.length, 1);
  assert.equal(medicines[0].physical_quantity, 100);
  assert.equal(medicines[0].reserved_quantity, 25);
  assert.equal(medicines[0].available_quantity, 75);
});

test("confirmRequestReceived and reject reviewMedicineRequest queue idempotent RPCs on network failure", async () => {
  localStorage.removeItem("prds_offline_outbox_queue");
  await refreshPendingCount();
  setNetworkOnlineState(true);
  saveUserSession(
    { id: "user-req-queue", email: "pharma@naga.gov.ph" },
    { id: "user-req-queue", role: "PHARMA_II", facility_id: "fac-cho" }
  );
  saveSnapshot(STORAGE_KEYS.REQUESTS, [
    { id: "req-101", status: "RELEASED", facility_id: "fac-bhw-1", items: [] },
    { id: "req-102", status: "PENDING", facility_id: "fac-bhw-1", items: [] },
  ]);

  const originalRpc = supabase.rpc;
  supabase.rpc = async () => {
    throw new TypeError("Failed to fetch");
  };

  try {
    const confirmRes = await confirmRequestReceived({ requestId: "req-101" });
    assert.equal(confirmRes[0].queued, true);
    assert.equal(confirmRes[0].status, "COMPLETED");

    const rejectRes = await reviewMedicineRequest({
      requestId: "req-102",
      status: "REJECTED",
      remarks: "Out of stock",
    });
    assert.equal(rejectRes.queued, true);
    assert.equal(rejectRes.status, "REJECTED");

    const pending = await getPendingMutations();
    assert.equal(pending.length, 2);
    assert.equal(pending[0].target, "confirm_request_received_idempotent");
    assert.ok(JSON.parse(pending[0].payload_json).p_operation_id);
    assert.equal(pending[1].target, "reject_medicine_request_idempotent");
    assert.ok(JSON.parse(pending[1].payload_json).p_operation_id);
  } finally {
    supabase.rpc = originalRpc;
    localStorage.removeItem("prds_offline_outbox_queue");
    await refreshPendingCount();
  }
});

test("confirmRequestReceived forwards midday PHT p_completed_at when CHO backdates completion", async () => {
  localStorage.removeItem("prds_offline_outbox_queue");
  await refreshPendingCount();
  setNetworkOnlineState(true);
  saveUserSession(
    { id: "user-req-backdate", email: "pharma@naga.gov.ph" },
    { id: "user-req-backdate", role: "PHARMA_II", facility_id: "fac-cho" }
  );
  saveSnapshot(STORAGE_KEYS.REQUESTS, [
    {
      id: "req-202",
      status: "APPROVED",
      facility_id: "fac-bhw-1",
      approved_at: "2026-12-18T02:00:00.000Z",
      items: [],
    },
  ]);

  const originalRpc = supabase.rpc;
  supabase.rpc = async () => {
    throw new TypeError("Failed to fetch");
  };

  try {
    const res = await confirmRequestReceived({
      requestId: "req-202",
      completedAt: "2026-12-11",
    });
    assert.equal(res[0].queued, true);
    assert.equal(res[0].status, "COMPLETED");
    assert.equal(res[0].received_at, "2026-12-11T12:00:00+08:00");

    const pending = await getPendingMutations();
    assert.equal(pending.length, 1);
    const payload = JSON.parse(pending[0].payload_json);
    assert.equal(payload.request_id, "req-202");
    assert.equal(payload.p_completed_at, "2026-12-11T12:00:00+08:00");
  } finally {
    supabase.rpc = originalRpc;
    localStorage.removeItem("prds_offline_outbox_queue");
    await refreshPendingCount();
  }
});

