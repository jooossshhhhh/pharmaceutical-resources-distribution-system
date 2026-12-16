import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFacilityView,
  filterFacilities,
  findDuplicateFacilities,
  formatFacilitySaveError,
  getHealthMeta,
  getStockStatus,
  isChoFacility,
  isPaperBasedFacility,
  getMonthlyReconciliationKey,
  isFacilityReconciledForMonth,
  getFacilityNetworkStats,
  sortFacilities,
} from "./facilityUtils.js";
import { formatStatus } from "./facilityFormat.js";

const facility = {
  id: "facility-a",
  facility_name: "Inayagan Barangay Health Center",
  facility_code: "IHC",
  facility_type: "HEALTH_CENTER",
  address: "Inayagan, City of Naga, Cebu",
  status: "ACTIVE",
};

test("buildFacilityView summarizes related stock, patients, requests, and forecasts", () => {
  const view = buildFacilityView(facility, {
    inventory: [
      {
        facility_id: "facility-a",
        quantity: 10,
        threshold: 20,
        medicine: { unit_cost: 5 },
      },
      {
        facility_id: "facility-a",
        quantity: 100,
        threshold: 20,
        medicine: { unit_cost: 2 },
      },
      {
        facility_id: "facility-b",
        quantity: 999,
        threshold: 1,
        medicine: { unit_cost: 1 },
      },
    ],
    requests: [
      { facility_id: "facility-a", status: "PENDING" },
      { facility_id: "facility-a", status: "COMPLETED" },
      { facility_id: "facility-b", status: "PENDING" },
    ],
    patients: [
      { facility_id: "facility-a" },
      { facility_id: "facility-a" },
      { facility_id: "facility-b" },
    ],
    forecasts: [
      { facility_id: "facility-a", predicted_quantity: 30 },
      { facility_id: "facility-a", predicted_quantity: 20 },
    ],
  });

  assert.equal(view.stockCounts.totalQuantity, 110);
  assert.equal(view.stockCounts.totalValue, 250);
  assert.equal(view.stockCounts.LOW, 1);
  assert.equal(view.stockCounts.HEALTHY, 1);
  assert.equal(view.pendingRequests, 1);
  assert.equal(view.patientCount, 2);
  assert.equal(view.forecastTotal, 50);
});

test("getStockStatus maps threshold levels to PRDS health states", () => {
  assert.equal(getStockStatus({ quantity: 0, threshold: 10 }), "CRITICAL");
  assert.equal(getStockStatus({ quantity: 2, threshold: 10 }), "CRITICAL");
  assert.equal(getStockStatus({ quantity: 8, threshold: 10 }), "LOW");
  assert.equal(getStockStatus({ quantity: 12, threshold: 10 }), "WATCH");
  assert.equal(getStockStatus({ quantity: 30, threshold: 10 }), "HEALTHY");
});

test("stock health labels use simple facility-facing terms", () => {
  assert.equal(getHealthMeta("WATCH").label, "Warning");
});

test("facilities without inventory are marked as unassessed, not warned", () => {
  const view = buildFacilityView(facility, {
    inventory: [],
    requests: [],
    patients: [],
    forecasts: [],
  });

  assert.equal(view.healthPercent, null);
  assert.equal(view.stockHealth, "NO_DATA");
  assert.equal(getHealthMeta(view.stockHealth).label, "No stock data");
});

test("missing facility status has a readable fallback", () => {
  assert.equal(formatStatus(null), "Unknown");
  assert.equal(formatStatus("ACTIVE"), "Active");
});

test("filterFacilities searches facility metadata and stock health", () => {
  const facilities = [
    buildFacilityView(facility, {
      inventory: [{ facility_id: "facility-a", quantity: 0, threshold: 10 }],
      requests: [],
      patients: [],
      forecasts: [],
    }),
    buildFacilityView(
      {
        ...facility,
        id: "facility-b",
        facility_name: "City Health Office",
        facility_code: "CONHO",
        facility_type: "CHO",
        address: "East Poblacion, City of Naga, Cebu",
      },
      { inventory: [], requests: [], patients: [], forecasts: [] }
    ),
  ];

  assert.deepEqual(
    filterFacilities(facilities, { searchTerm: "inayagan", stockFilter: "ALL" }).map(
      (item) => item.id
    ),
    ["facility-a"]
  );
  assert.deepEqual(
    filterFacilities(facilities, { searchTerm: "critical", stockFilter: "ALL" }).map(
      (item) => item.id
    ),
    ["facility-a"]
  );
});

test("sortFacilities keeps facility name order deterministic", () => {
  const facilities = [
    { id: "b", facility_name: "Tuyan Health Center" },
    { id: "a", facility_name: "Alpaco Barangay Health Center" },
  ];

  assert.deepEqual(sortFacilities(facilities, "ASC").map((item) => item.id), ["a", "b"]);
  assert.deepEqual(sortFacilities(facilities, "DESC").map((item) => item.id), ["b", "a"]);
});

test("isChoFacility accurately distinguishes the City Health Office central hub", () => {
  assert.equal(isChoFacility({ facility_code: "CHO-NAGA" }), true);
  assert.equal(isChoFacility({ facility_code: "cho" }), true);
  assert.equal(isChoFacility({ facility_type: "CHO" }), true);
  assert.equal(isChoFacility({ facility_type: "MAIN_HEALTH_CENTER" }), true);
  assert.equal(isChoFacility({ facility_name: "City Health Office - City of Naga" }), true);
  assert.equal(isChoFacility({ facility_name: "Central Health Office - City of Naga" }), true);
  assert.equal(isChoFacility("City Health Office - City of Naga"), true);
  assert.equal(isChoFacility("CHO"), true);
  assert.equal(isChoFacility("CHO-NAGA"), true);
  assert.equal(isChoFacility("0b7e2eaa-1072-4fb1-8e14-d6fb46097aad"), true);
  assert.equal(isChoFacility({ id: "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad" }), true);
  assert.equal(isChoFacility("Inayagan Barangay Health Center"), false);
  assert.equal(isChoFacility("Tuyan Health Center"), false);

  // Standard health stations should return false
  assert.equal(isChoFacility({ facility_code: "IHC", facility_name: "Inayagan Health Station" }), false);
  assert.equal(isChoFacility({ facility_code: "BHS-TUYAN", facility_name: "Tuyan Health Center" }), false);
  assert.equal(isChoFacility({ id: "ef6dc643-fe33-4dd5-af75-5f8806eaf492" }), false);
  assert.equal(isChoFacility(null), false);
  assert.equal(isChoFacility(undefined), false);
});

test("isPaperBasedFacility correctly identifies offline and paper-based stations", () => {
  assert.equal(isPaperBasedFacility({ connectivity_mode: "PAPER_BASED" }), true);
  assert.equal(isPaperBasedFacility({ connectivity_mode: "ONLINE_SYSTEM" }), false);
  assert.equal(isPaperBasedFacility({ connectivity_mode: null }), false);
  assert.equal(isPaperBasedFacility(null), false);
  assert.equal(isPaperBasedFacility(undefined), false);
});

test("getMonthlyReconciliationKey constructs consistent key format", () => {
  assert.equal(getMonthlyReconciliationKey("fac-123", 2026, 11), "fac-123:2026-11");
  assert.equal(getMonthlyReconciliationKey("fac-123", 2026, 4), "fac-123:2026-04");
  assert.equal(getMonthlyReconciliationKey(null, 2026, 11), null);
});

test("isFacilityReconciledForMonth checks reconciliation presence", () => {
  const mockRecMap = {
    "fac-123:2026-11": { reconciledAt: "2026-11-01T00:00:00.000Z", itemCount: 5 },
  };

  assert.equal(isFacilityReconciledForMonth("fac-123", 2026, 11, mockRecMap), true);
  assert.equal(isFacilityReconciledForMonth("fac-123", 2026, 10, mockRecMap), false);
  assert.equal(isFacilityReconciledForMonth("fac-456", 2026, 11, mockRecMap), false);
  assert.equal(isFacilityReconciledForMonth(null, 2026, 11, mockRecMap), false);
});

test("getFacilityNetworkStats calculates connectivity breakdown and adoption rate", () => {
  const facilities = [
    // CHO Central Hub
    {
      id: "cho-hub",
      facility_name: "City Health Office",
      facility_code: "CONHO",
      facility_type: "CHO",
      latitude: "10.2",
      longitude: "123.7",
    },
    // Online station 1
    {
      id: "fac-online-1",
      facility_name: "Alpaco Barangay Health Center",
      connectivity_mode: "ONLINE_SYSTEM",
      latitude: "10.22",
      longitude: "123.72",
    },
    // Online station 2 (defaults to online when connectivity_mode is omitted or null)
    {
      id: "fac-online-2",
      facility_name: "Inayagan Barangay Health Center",
      latitude: "10.25",
      longitude: "123.75",
    },
    // Paper station 1 (reconciled)
    {
      id: "fac-paper-1",
      facility_name: "Lanas Barangay Health Center",
      connectivity_mode: "PAPER_BASED",
      latitude: "10.18",
      longitude: "123.68",
    },
    // Paper station 2 (pending reconciliation)
    {
      id: "fac-paper-2",
      facility_name: "Mainit Barangay Health Center",
      connectivity_mode: "PAPER_BASED",
      latitude: "10.19",
      longitude: "123.69",
    },
    // Station without lat/lng coordinates (unmapped)
    {
      id: "fac-unmapped",
      facility_name: "Unmapped Health Center",
      connectivity_mode: "PAPER_BASED",
    },
  ];

  const mockRecMap = {
    "fac-paper-1:2026-11": { reconciledAt: "2026-11-05T00:00:00.000Z", itemCount: 4 },
  };

  const stats = getFacilityNetworkStats(facilities, 2026, 11, mockRecMap);

  assert.equal(stats.mappedCount, 5); // 1 CHO + 2 Online + 2 Paper (excludes unmapped)
  assert.equal(stats.choHubCount, 1);
  assert.equal(stats.barangayStationsTotal, 4); // excludes CHO Hub
  assert.equal(stats.onlineCount, 2);
  assert.equal(stats.paperCount, 2);
  assert.equal(stats.reconciledPaperCount, 1);
  assert.equal(stats.pendingPaperCount, 1);
  assert.equal(stats.adoptionPercent, 50); // 2 of 4 = 50%
  assert.equal(stats.rolloutLabel, "2 of 4 (50%) System-Connected");
});

test("findDuplicateFacilities detects duplicate name, code, address, and map coordinates", () => {
  const existing = [
    {
      id: "fac-1",
      facility_name: "Alpaco Barangay Health Center",
      facility_code: "HC-ALPACO",
      address: "Alpaco Barangay Hall, Naga, 6037",
      latitude: 10.2211,
      longitude: 123.7111,
    },
    {
      id: "fac-2",
      facility_name: "Bairan Barangay Health Center",
      facility_code: "HC-BAIRAN",
      address: "Bairan Barangay Hall, Naga, 6037",
      latitude: null,
      longitude: null,
    },
  ];

  // Case/whitespace-insensitive name match
  const byName = findDuplicateFacilities({
    facilities: existing,
    formValues: {
      facility_name: "  alpaco  barangay health center ",
      facility_code: "HC-NEW",
      address: "New Hall, Naga",
      latitude: null,
      longitude: null,
    },
  });
  assert.equal(byName.hasDuplicate, true);
  assert.equal(byName.matchedByField.facility_name?.id, "fac-1");
  assert.match(byName.duplicateMessage, /already exists/i);

  // Code match regardless of case/spacing
  const byCode = findDuplicateFacilities({
    facilities: existing,
    formValues: {
      facility_name: "Unique Health Station",
      facility_code: "hc - bairan",
      address: "Unique Address",
      latitude: null,
      longitude: null,
    },
  });
  assert.equal(byCode.hasDuplicate, true);
  assert.equal(byCode.matchedByField.facility_code?.id, "fac-2");

  // Location match by address OR nearby map pin coordinates
  const byLocation = findDuplicateFacilities({
    facilities: existing,
    formValues: {
      facility_name: "Another Station",
      facility_code: "HC-ANOTHER",
      address: "Other Street",
      latitude: 10.22112,
      longitude: 123.71108,
    },
  });
  assert.equal(byLocation.hasDuplicate, true);
  assert.equal(byLocation.matchedByField.coordinates?.id, "fac-1");

  // Null coordinates on both records must NOT falsely match
  const distinctWithNullCoords = findDuplicateFacilities({
    facilities: existing,
    formValues: {
      facility_name: "Tangke Barangay Health Center",
      facility_code: "HC-TANGKE",
      address: "Tangke Hall, Naga, 6037",
      latitude: null,
      longitude: null,
    },
  });
  assert.equal(distinctWithNullCoords.hasDuplicate, false);

  // Editing an existing facility excludes its own record id
  const editingSelf = findDuplicateFacilities({
    facilities: existing,
    formValues: existing[0],
    excludeId: "fac-1",
  });
  assert.equal(editingSelf.hasDuplicate, false);
});

test("formatFacilitySaveError converts unique constraint errors into user-friendly duplicate notice", () => {
  const duplicateMsg = formatFacilitySaveError({
    code: "23505",
    message: 'duplicate key value violates unique constraint "facilities_facility_code_key"',
  });
  assert.match(duplicateMsg, /already exists/i);
});

