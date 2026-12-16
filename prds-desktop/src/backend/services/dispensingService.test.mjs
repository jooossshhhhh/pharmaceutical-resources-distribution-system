import assert from "node:assert/strict";
import test from "node:test";
import { getSnapshot, saveUserSession, saveSnapshot, STORAGE_KEYS } from "../database/snapshotStore.js";
import { setNetworkOnlineState } from "../sync/networkStatus.js";
import {
  completeWalkInDispensing,
  getLocalWalkInInventory,
  getSyncSnapshotWalkInInventory,
  getWalkInInventory,
  voidDispensingTransaction,
} from "./dispensingService.js";
import { buildMedicineOptions } from "../../shared/utils/dispensingUtils.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key) {
      map.delete(key);
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

const CHO_ID = "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad";
const INAYAGAN_ID = "ef6dc643-fe33-4dd5-af75-5f8806eaf492";

const MOCK_FACILITIES = [
  {
    id: CHO_ID,
    facility_name: "City Health Office - City of Naga",
    facility_code: "CHO-NAGA",
    facility_type: "CHO",
    status: "ACTIVE",
  },
  {
    id: INAYAGAN_ID,
    facility_name: "Inayagan Barangay Health Center",
    facility_code: "HC-INAYAGAN",
    facility_type: "HEALTH_CENTER",
    status: "ACTIVE",
  },
];

const MOCK_MEDICINES = [
  {
    id: "med-folic",
    generic_name: "Folic acid",
    dosage: "5 mg",
    unit_of_measure: "tablet",
    categories: ["Vitamins & Minerals"],
  },
  {
    id: "med-multi",
    generic_name: "Multivitamins",
    dosage: "Standard formulation",
    unit_of_measure: "capsule",
    categories: ["Vitamins & Minerals"],
  },
  {
    id: "med-albendazole",
    generic_name: "Albendazole",
    dosage: "400 mg chewable tablet",
    unit_of_measure: "tablet",
    categories: ["Anti-infectives"],
  },
];

const MOCK_INVENTORY = [
  {
    id: "lot-cho-1",
    facility_id: CHO_ID,
    medicine_id: "med-multi",
    batch_number: "0827024",
    brand_name: "Ritemed",
    quantity: 19494,
    date_received: "2026-08-27",
    expiration_date: "2027-05-31",
    status: "ACTIVE",
  },
  {
    id: "lot-cho-2",
    facility_id: CHO_ID,
    medicine_id: "med-albendazole",
    batch_number: "0827021",
    brand_name: "Zentel",
    quantity: 1157,
    date_received: "2026-08-27",
    expiration_date: "2027-03-31",
    status: "ACTIVE",
  },
  {
    id: "lot-inayagan-1",
    facility_id: INAYAGAN_ID,
    medicine_id: "med-folic",
    batch_number: "0827028",
    brand_name: "Ritemed",
    quantity: 100,
    date_received: "2026-10-27",
    expiration_date: "2026-12-31",
    status: "ACTIVE",
  },
];

test("CHO dispensing fetches and hydrates only City Health Office inventory stocks", async () => {
  globalThis.localStorage = createMemoryStorage();
  setNetworkOnlineState(false);

  saveUserSession(
    { id: "user-cho", email: "cho@naga.gov.ph" },
    { id: "user-cho", role: "PHARMA_II", facility_id: CHO_ID }
  );
  saveSnapshot(STORAGE_KEYS.FACILITIES, MOCK_FACILITIES);
  saveSnapshot(STORAGE_KEYS.MEDICINES, MOCK_MEDICINES);
  saveSnapshot(STORAGE_KEYS.INVENTORY, MOCK_INVENTORY);
  saveSnapshot(STORAGE_KEYS.STOCK_RETURNS, []);

  const syncLots = getSyncSnapshotWalkInInventory(CHO_ID);
  assert.equal(syncLots.length, 2);
  assert.ok(syncLots.every((lot) => lot.facility_id === CHO_ID));

  const localLots = await getLocalWalkInInventory("CHO");
  assert.equal(localLots.length, 2);

  const walkInLots = await getWalkInInventory(CHO_ID);
  assert.equal(walkInLots.length, 2);
  assert.equal(walkInLots[0].medicine.generic_name, "Albendazole");
  assert.equal(walkInLots[1].medicine.generic_name, "Multivitamins");

  const options = buildMedicineOptions(walkInLots, "");
  assert.equal(options.length, 2);
});

test("BHW dispensing fetches and hydrates only the assigned Barangay Health Center inventory stocks", async () => {
  globalThis.localStorage = createMemoryStorage();
  setNetworkOnlineState(false);

  saveUserSession(
    { id: "user-bhw", email: "inayagan@naga.gov.ph" },
    { id: "user-bhw", role: "BHW", facility_id: INAYAGAN_ID }
  );
  saveSnapshot(STORAGE_KEYS.FACILITIES, MOCK_FACILITIES);
  saveSnapshot(STORAGE_KEYS.MEDICINES, MOCK_MEDICINES);
  saveSnapshot(STORAGE_KEYS.INVENTORY, MOCK_INVENTORY);

  const syncLots = getSyncSnapshotWalkInInventory(INAYAGAN_ID);
  assert.equal(syncLots.length, 1);
  assert.equal(syncLots[0].facility_id, INAYAGAN_ID);
  assert.equal(syncLots[0].medicine.generic_name, "Folic acid");

  const walkInLots = await getWalkInInventory(INAYAGAN_ID);
  assert.equal(walkInLots.length, 1);
  assert.equal(walkInLots[0].id, "lot-inayagan-1");
  assert.equal(walkInLots[0].facility.facility_name, "Inayagan Barangay Health Center");

  const options = buildMedicineOptions(walkInLots, "");
  assert.equal(options.length, 1);
  assert.equal(options[0].total_quantity, 100);
});

test("completeWalkInDispensing records batch-linked optimistic rows and voidDispensingTransaction restores exact batches safely", async () => {
  globalThis.localStorage = createMemoryStorage();
  setNetworkOnlineState(false);

  saveUserSession(
    { id: "user-bhw-void", email: "bhw-void@naga.gov.ph" },
    { id: "user-bhw-void", role: "BHW", facility_id: INAYAGAN_ID }
  );
  saveSnapshot(STORAGE_KEYS.FACILITIES, MOCK_FACILITIES);
  saveSnapshot(STORAGE_KEYS.MEDICINES, MOCK_MEDICINES);
  saveSnapshot(STORAGE_KEYS.PATIENTS, [
    { id: "pat-1", first_name: "Ana", last_name: "Cruz" },
  ]);
  saveSnapshot(STORAGE_KEYS.DISPENSING, [
    {
      id: "disp-unlinked-no-batch",
      dispensing_transaction_id: "tx-unlinked",
      facility_id: INAYAGAN_ID,
      medicine_id: "med-folic",
      inventory_id: null,
      quantity: 5,
      batch: null,
    },
  ]);
  saveSnapshot(STORAGE_KEYS.INVENTORY, [
    {
      id: "lot-folic-1",
      facility_id: INAYAGAN_ID,
      medicine_id: "med-folic",
      batch_number: "B-EARLY",
      quantity: 4,
      date_received: "2026-09-01",
      expiration_date: "2028-03-31",
      status: "ACTIVE",
    },
    {
      id: "lot-folic-2",
      facility_id: INAYAGAN_ID,
      medicine_id: "med-folic",
      batch_number: "B-LATE",
      quantity: 6,
      date_received: "2026-09-15",
      expiration_date: "2028-06-30",
      status: "ACTIVE",
    },
  ]);

  const txResult = await completeWalkInDispensing({
    facilityId: INAYAGAN_ID,
    patientId: "pat-1",
    prescribedBy: "Dr. Reyes",
    items: [{ medicine_id: "med-folic", needed_quantity: 12, quantity: 12 }],
  });
  assert.equal(txResult.queued, true);

  const invAfterDispense = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  assert.equal(invAfterDispense.find((l) => l.id === "lot-folic-1").quantity, 0);
  assert.equal(invAfterDispense.find((l) => l.id === "lot-folic-2").quantity, 0);

  const dispRows = getSnapshot(STORAGE_KEYS.DISPENSING, []).filter(
    (d) => d.dispensing_transaction_id === txResult.transaction_id
  );
  assert.equal(dispRows.length, 3);
  assert.equal(dispRows.find((r) => r.inventory_id === "lot-folic-1").quantity, 4);
  assert.equal(dispRows.find((r) => r.inventory_id === "lot-folic-2").quantity, 6);
  assert.equal(dispRows.find((r) => r.is_deficit === true).quantity, 2);

  // Voiding the batch-linked transaction must restore 4 + 6 = 10 and ignore the 2 deficit units
  await voidDispensingTransaction({
    transactionId: txResult.transaction_id,
    reason: "Wrong dosage entry",
  });

  const invAfterVoid = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  assert.equal(invAfterVoid.find((l) => l.id === "lot-folic-1").quantity, 4);
  assert.equal(invAfterVoid.find((l) => l.id === "lot-folic-2").quantity, 6);

  // Repeating void locally must not double-restore
  await voidDispensingTransaction({
    transactionId: txResult.transaction_id,
    reason: "Duplicate tap",
  });
  const invAfterSecondVoid = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  assert.equal(invAfterSecondVoid.find((l) => l.id === "lot-folic-1").quantity, 4);
  assert.equal(invAfterSecondVoid.find((l) => l.id === "lot-folic-2").quantity, 6);

  // Voiding an unlinked legacy row missing batch_number must NOT inflate every lot of the medicine
  await voidDispensingTransaction({
    transactionId: "tx-unlinked",
    reason: "Cleanup",
  });
  const invAfterUnlinkedVoid = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  assert.equal(invAfterUnlinkedVoid.find((l) => l.id === "lot-folic-1").quantity, 4);
  assert.equal(invAfterUnlinkedVoid.find((l) => l.id === "lot-folic-2").quantity, 6);
});


