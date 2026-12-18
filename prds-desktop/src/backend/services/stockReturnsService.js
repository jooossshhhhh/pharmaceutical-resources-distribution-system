/**
 * PRDS Stock Returns Service
 * Handles returned medicine stock from Barangay Health Centers as a separate
 * ledger from supplier procurement inventory.
 * 
 * Uses simplified, user-friendly terminology: "Return ID" and "Confirm".
 */

import { supabase } from "../client/supabase.js";
import { getSqliteDb, isTauriEnvironment } from "../database/sqliteClient.js";
import { getSnapshot, saveSnapshot, STORAGE_KEYS } from "../database/snapshotStore.js";
import { batchUpsertSqliteRecords } from "../client/tableRepositoryAdapters.js";
import { isCurrentNetworkOnline } from "../sync/networkStatus.js";
import { isConnectivityError } from "../client/networkErrorUtils.js";
import { enqueueMutation } from "../sync/outboxQueue.js";
import {
  formatReturnId,
  isCommercialInventoryRow,
  isDisposedLot,
} from "../../shared/utils/inventoryUtils.js";

export { formatReturnId };

export const RETURN_REASON_OPTIONS = [
  { value: "PROGRAM_ENDED", label: "Program Ended", tone: "bg-blue-100 text-blue-700" },
  { value: "EXCESS_STOCK", label: "Excess Stock / Overstocked", tone: "bg-emerald-100 text-emerald-700" },
  { value: "NEARING_EXPIRY", label: "Nearing Expiration", tone: "bg-amber-100 text-amber-700" },
  { value: "REALLOCATION", label: "Reallocation / Recall", tone: "bg-purple-100 text-purple-700" },
  { value: "COLD_CHAIN_ALERT", label: "Temperature Alert / Storage Issue", tone: "bg-rose-100 text-rose-700" },
  { value: "DAMAGED_TRANSIT", label: "Damaged in Transit / Defective", tone: "bg-red-100 text-red-700" },
  { value: "OTHER", label: "Other Routine Return", tone: "bg-slate-100 text-slate-700" },
];

export const RETURN_STATUS_OPTIONS = [
  { value: "PENDING", label: "Pending", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  { value: "CONFIRMED", label: "Confirmed", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  { value: "CANCELLED", label: "Cancelled", tone: "bg-rose-100 text-rose-800 border-rose-200" },
];

const isOnline = () => typeof navigator === "undefined" ? true : navigator.onLine;

const hasActiveAuthSession = async () => {
  if (!isOnline()) return false;
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data?.session?.access_token);
  } catch {
    return false;
  }
};

const createId = () =>
  globalThis.crypto?.randomUUID?.() || `ret_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

const normalizeLotNo = (value = "") => String(value || "").trim().toUpperCase();

const toPositiveInt = (value, fallback = 0) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const toMoneyNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

export const getReturnReasonLabel = (reason) => {
  const found = RETURN_REASON_OPTIONS.find((opt) => opt.value === reason);
  return found ? found.label : (reason || "Routine Return");
};

export const getReturnReasonTone = (reason) => {
  const found = RETURN_REASON_OPTIONS.find((opt) => opt.value === reason);
  return found ? found.tone : "bg-slate-100 text-slate-700";
};

export const getReturnStatusBadge = (status) => {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "CONFIRMED" || normalized === "VERIFIED" || normalized === "RECEIVED") {
    return { value: "CONFIRMED", label: "Confirmed", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" };
  }
  if (normalized === "CANCELLED") {
    return { value: "CANCELLED", label: "Cancelled", tone: "bg-rose-100 text-rose-800 border-rose-200" };
  }
  if (normalized === "PENDING") {
    return { value: "PENDING", label: "Pending", tone: "bg-amber-100 text-amber-800 border-amber-200" };
  }
  return { value: status || "PENDING", label: status || "Pending", tone: "bg-slate-100 text-slate-700 border-slate-200" };
};

/**
 * Generates a clean, compact Return ID matching system-wide standards (e.g. RET-HGKO2601).
 */
export const generateReturnId = (_facilityCode = "BHW") => {
  const randomSuffix = Math.random().toString(36).substring(2, 10).toUpperCase().padEnd(8, "0");
  return `RET-${randomSuffix}`;
};

// Backward-compatible alias
export const generateReturnSlipNo = generateReturnId;

/**
 * Normalizes brand name by stripping placeholder words like "generic", "none", "n/a", etc.
 */
export const formatBrandName = (brand) => {
  if (!brand) return "";
  const trimmed = String(brand).trim();
  const lower = trimmed.toLowerCase();
  if (
    lower === "generic" ||
    lower === "generic (no brand)" ||
    lower === "none" ||
    lower === "n/a" ||
    lower === "—" ||
    lower === "-"
  ) {
    return "";
  }
  return trimmed;
};

/**
 * Resolves complete and accurate medicine metadata (generic name, brand, dosage, unit of measure, costing)
 * for a stock return item with fallbacks to medicines catalogue and inventory batches.
 */
export function resolveStockReturnMedicineInfo(item, { medicinesMap, medicines = [], inventory = [] } = {}) {
  if (!item) {
    return {
      genericName: "Medicine Item",
      dosage: "",
      brand: "",
      unit: "units",
      itemQty: 0,
      itemCost: 0,
      itemTotal: 0,
    };
  }

  // 1. Direct or Map Lookup from medicinesMap
  let med =
    item.medicine ||
    (item.medicine_id && medicinesMap?.get ? medicinesMap.get(item.medicine_id) : null) ||
    (item.medicine_name && medicinesMap?.get ? medicinesMap.get(item.medicine_name.toLowerCase().trim()) : null);

  // 2. Partial / Substring Match across medicines list
  if (!med && item.medicine_name && Array.isArray(medicines)) {
    const cleanName = item.medicine_name.toLowerCase().trim();
    for (const m of medicines) {
      const gName = (m.generic_name || "").toLowerCase().trim();
      if (gName && (gName.includes(cleanName) || cleanName.includes(gName))) {
        med = m;
        break;
      }
    }
  }

  // 3. Fallback to matching batch in inventory by lot_no
  const lotQuery = item.lot_no || item.batch_number;
  let invBatch = null;
  if (lotQuery && Array.isArray(inventory) && inventory.length > 0) {
    invBatch = inventory.find(
      (b) => (b.lot_no && b.lot_no === lotQuery) || (b.batch_number && b.batch_number === lotQuery)
    );
    if (!med && invBatch?.medicine_id && medicinesMap?.get) {
      med = medicinesMap.get(invBatch.medicine_id) || null;
    }
  }

  // 4. Resolve Generic Name
  const genericName =
    item.medicine_name ||
    item.medicine?.generic_name ||
    med?.generic_name ||
    invBatch?.generic_name ||
    invBatch?.medicine_name ||
    "Medicine Item";

  // 5. Resolve Dosage
  let dosage =
    item.dosage ||
    item.medicine?.dosage ||
    med?.dosage ||
    invBatch?.dosage ||
    "";

  if (!dosage) {
    const dosageMatch = (item.medicine_name || genericName).match(
      /\b(\d+(?:\.\d+)?\s*(?:mg|g|ml|mcg|iu|%)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:mg|g|ml|mcg|iu|%)?)?)\b/i
    );
    if (dosageMatch) {
      dosage = dosageMatch[0].trim();
    }
  }

  // 6. Resolve Brand
  const brand =
    formatBrandName(item.brand_name) ||
    formatBrandName(item.medicine?.brand_name) ||
    formatBrandName(med?.brand_name) ||
    formatBrandName(invBatch?.brand_name) ||
    "";

  // 7. Resolve Packaging Unit
  const unit =
    item.unit_of_measure ||
    item.packaging_unit ||
    item.medicine?.unit_of_measure ||
    med?.unit_of_measure ||
    invBatch?.unit_of_measure ||
    invBatch?.packaging_unit ||
    "units";

  const itemQty = parseInt(item.quantity, 10) || 0;

  const rawCost = parseFloat(item.unit_cost);
  const itemCost =
    !isNaN(rawCost) && rawCost > 0
      ? rawCost
      : med?.unit_cost != null && !isNaN(parseFloat(med.unit_cost))
      ? parseFloat(med.unit_cost)
      : invBatch?.unit_cost != null && !isNaN(parseFloat(invBatch.unit_cost))
      ? parseFloat(invBatch.unit_cost)
      : 0;

  const itemTotal = itemQty * itemCost;

  return {
    genericName,
    dosage,
    brand,
    unit,
    itemQty,
    itemCost,
    itemTotal,
  };
}

export function buildStockReturnPayload({
  formValues = {},
  medicine = null,
  userProfile = null,
  facilityCode = "",
  nowIso = new Date().toISOString(),
} = {}) {
  const isBhw = userProfile?.role === "BHW";
  const facilityId = isBhw ? userProfile?.facility_id : formValues.facility_id;
  const lotNo = normalizeLotNo(formValues.lot_no || formValues.batch_number);
  const quantity = toPositiveInt(formValues.quantity);
  const medicineName =
    formValues.medicine_name || medicine?.generic_name || medicine?.medicine_name || "";
  const brandName = formValues.brand_name || medicine?.brand_name || "";
  const dosage = formValues.dosage || medicine?.dosage || null;
  const unitOfMeasure =
    formValues.unit_of_measure || formValues.packaging_unit || medicine?.unit_of_measure || medicine?.packaging_unit || null;

  if (!facilityId) {
    throw new Error("Returning Barangay Health Center is required.");
  }
  if (!lotNo) {
    throw new Error("Lot number is required.");
  }
  if (!formValues.medicine_id && !medicineName) {
    throw new Error("Medicine name is required.");
  }
  if (quantity <= 0) {
    throw new Error("Quantity must be greater than zero.");
  }
  if (!formValues.expiration_date) {
    throw new Error("Expiration date is required.");
  }

  const returnId =
    formValues.return_id ||
    formValues.return_slip_no ||
    generateReturnId(facilityCode || (isBhw ? "BHW" : "CHO"));

  const isCho = userProfile?.role === "PHARMA_I" || userProfile?.role === "PHARMA_II";
  const rawStatus = formValues.status ? String(formValues.status).toUpperCase() : "";
  const status = rawStatus || (isCho ? "CONFIRMED" : "PENDING");
  const isConfirmed = status === "CONFIRMED" || status === "VERIFIED";

  return {
    id: formValues.id || createId(),
    return_id: returnId,
    facility_id: facilityId,
    source_inventory_id: formValues.source_inventory_id || null,
    medicine_id: formValues.medicine_id || medicine?.id || null,
    medicine_name: medicineName,
    brand_name: brandName,
    dosage,
    unit_of_measure: unitOfMeasure,
    lot_no: lotNo,
    quantity,
    unit_cost: toMoneyNumber(formValues.unit_cost),
    expiration_date: formValues.expiration_date,
    reason: formValues.reason || formValues.return_reason || "EXCESS_STOCK",
    status: isConfirmed ? "CONFIRMED" : "PENDING",
    remarks: formValues.remarks || null,
    submitted_by_id: formValues.submitted_by_id || userProfile?.id || null,
    submitted_at: formValues.submitted_at || nowIso,
    confirmed_by_id: isConfirmed ? (formValues.confirmed_by_id || userProfile?.id || null) : null,
    confirmed_at: isConfirmed ? (formValues.confirmed_at || nowIso) : null,
    created_at: formValues.created_at || nowIso,
    updated_at: nowIso,
  };
}

export function flattenStockReturnRows(rows = []) {
  const flattened = [];

  for (const row of rows || []) {
    if (!row) continue;

    const rawReturnId =
      row.return_id ||
      row.return_slip_no ||
      (row.id ? (String(row.id).startsWith("ret") ? row.id : `RET-${String(row.id).slice(0, 8).toUpperCase()}`) : "-");

    const returnId = formatReturnId(rawReturnId);

    if (Array.isArray(row.items) && row.items.length > 0) {
      for (const item of row.items) {
        flattened.push({
          id: item.id,
          return_id: returnId,
          return_slip_no: returnId,
          lot_no: item.lot_no || item.batch_number || "",
          medicine_id: item.medicine_id || null,
          medicine_name: item.medicine_name || item.medicine?.generic_name || "",
          brand_name: item.brand_name || item.medicine?.brand_name || "",
          dosage: item.dosage || item.medicine?.dosage || null,
          unit_of_measure: item.unit_of_measure || item.packaging_unit || item.medicine?.unit_of_measure || item.medicine?.packaging_unit || null,
          quantity: toPositiveInt(item.quantity),
          unit_cost: toMoneyNumber(item.unit_cost),
          expiration_date: item.expiration_date || "",
          reason: item.reason || row.reason || row.return_reason || "OTHER",
          facility_id: row.facility_id || row.source_facility_id || "",
          facility: row.facility || row.source_facility || null,
          status: row.status || "PENDING",
        });
      }
      continue;
    }

    const medicine = row.medicine || {};
    flattened.push({
      ...row,
      return_id: returnId,
      return_slip_no: returnId,
      lot_no: row.lot_no || row.batch_number || "",
      medicine_name: row.medicine_name || medicine.generic_name || "",
      brand_name: row.brand_name || medicine.brand_name || "",
      dosage: row.dosage || medicine.dosage || null,
      unit_of_measure: row.unit_of_measure || row.packaging_unit || medicine.unit_of_measure || medicine.packaging_unit || null,
      quantity: toPositiveInt(row.quantity),
      unit_cost: toMoneyNumber(row.unit_cost),
      expiration_date: row.expiration_date || "",
      reason: row.reason || row.return_reason || "OTHER",
      facility_id: row.facility_id || row.source_facility_id || "",
      facility: row.facility || row.source_facility || null,
      status: row.status || "PENDING",
    });
  }

  return flattened;
}

/**
 * Deducts returned stock from the source facility's inventory ledger.
 * Updates local cache, SQLite, and Supabase.
 */
export async function deductFacilityStockForReturn({
  facilityId,
  medicineId,
  lotNo,
  sourceInventoryId = null,
  quantity = 0,
}) {
  if (!facilityId || quantity <= 0) return false;

  const currentInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  let targetRow = null;

  if (sourceInventoryId) {
    targetRow = currentInventory.find((item) => item.id === sourceInventoryId);
  }
  if (!targetRow) {
    const cleanLot = normalizeLotNo(lotNo);
    targetRow = currentInventory.find(
      (item) =>
        item.facility_id === facilityId &&
        normalizeLotNo(item.batch_number || item.lot_no) === cleanLot &&
        (!medicineId || item.medicine_id === medicineId)
    );
  }

  if (targetRow) {
    const currentQty = parseInt(targetRow.quantity, 10) || 0;
    const newQty = Math.max(0, currentQty - quantity);
    const nowIso = new Date().toISOString();

    // 1. Update snapshot
    const updatedInventory = currentInventory.map((item) =>
      item.id === targetRow.id ? { ...item, quantity: newQty, updated_at: nowIso } : item
    );
    saveSnapshot(STORAGE_KEYS.INVENTORY, updatedInventory);

    // 2. Update local SQLite if Tauri
    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        await db.execute(
          "UPDATE inventory SET quantity = ?, updated_at = ? WHERE id = ?",
          [newQty, nowIso, targetRow.id]
        );
      } catch (err) {
        console.warn("[stockReturnsService] SQLite inventory deduct error:", err);
      }
    }

    // Note: PostgreSQL trigger trg_handle_stock_return_lifecycle on public.stock_returns
    // atomically deducts source facility inventory when the stock_returns row is inserted
    // (including for BHW users whose RLS does not allow direct UPDATE on public.inventory).

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("prds:inventory-changed", {
          detail: { inventoryId: targetRow.id, newQuantity: newQty },
        })
      );
    }

    return true;
  }

  return false;
}

export async function fetchStockReturns(filters = {}) {
  let returnsData = [];

  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      const rows = await db.select(
        `SELECT sr.id,
                sr.return_id,
                sr.facility_id,
                sr.source_inventory_id,
                sr.medicine_id,
                sr.medicine_name,
                sr.brand_name,
                sr.dosage,
                sr.unit_of_measure,
                sr.lot_no,
                sr.quantity,
                sr.unit_cost,
                sr.expiration_date,
                sr.reason,
                sr.status,
                sr.remarks,
                sr.submitted_by_id,
                sr.submitted_at,
                sr.confirmed_by_id,
                sr.confirmed_at,
                sr.created_at,
                sr.updated_at,
                sr.is_synced,
                sr.data_json,
                f.facility_name as facility_name,
                f.facility_code as facility_code
         FROM stock_returns sr
         LEFT JOIN facilities f ON sr.facility_id = f.id
         ORDER BY sr.submitted_at DESC, sr.created_at DESC`
      );

      if (Array.isArray(rows) && rows.length > 0) {
        returnsData = rows.map((row) => ({
          ...row,
          return_id: formatReturnId(row.return_id),
          return_slip_no: formatReturnId(row.return_id || row.return_slip_no),
          facility: {
            id: row.facility_id,
            facility_name: row.facility_name || "Barangay Health Center",
            facility_code: row.facility_code || "BHW",
          },
        }));
        saveSnapshot(STORAGE_KEYS.STOCK_RETURNS, returnsData);

        // Normalize SQLite records in background if any had the legacy long format
        const legacy = rows.filter((r) => r.return_id && String(r.return_id).length > 12);
        if (legacy.length > 0) {
          getSqliteDb().then((db) => {
            legacy.forEach((leg) => {
              const shortId = formatReturnId(leg.return_id);
              if (shortId && shortId !== leg.return_id) {
                db.execute("UPDATE stock_returns SET return_id = ? WHERE id = ?", [shortId, leg.id]).catch(() => {});
                db.execute("UPDATE inventory SET po_number = ? WHERE po_number = ?", [shortId, leg.return_id]).catch(() => {});
              }
            });
          }).catch(() => {});
        }
      }
    } catch (sqliteErr) {
      console.warn("[stockReturnsService] SQLite read fallback:", sqliteErr);
    }
  }

  if (await hasActiveAuthSession()) {
    try {
      const result = await supabase
        .from("stock_returns")
        .select(`
          id,
          return_id,
          facility_id,
          source_inventory_id,
          medicine_id,
          medicine_name,
          brand_name,
          dosage,
          unit_of_measure,
          lot_no,
          quantity,
          unit_cost,
          expiration_date,
          reason,
          status,
          remarks,
          submitted_by_id,
          submitted_at,
          confirmed_by_id,
          confirmed_at,
          created_at,
          updated_at,
          facility:facilities!stock_returns_facility_id_fkey(id, facility_name, facility_code)
        `)
        .order("submitted_at", { ascending: false })
        .order("created_at", { ascending: false });

      if (!result.error && Array.isArray(result.data)) {
        returnsData = flattenStockReturnRows(result.data);
        saveSnapshot(STORAGE_KEYS.STOCK_RETURNS, returnsData);
      }
    } catch (cloudErr) {
      console.warn("[stockReturnsService] Remote Supabase fetch skipped:", cloudErr);
    }
  }

  if (!returnsData || returnsData.length === 0) {
    returnsData = flattenStockReturnRows(getSnapshot(STORAGE_KEYS.STOCK_RETURNS) || []);
  } else {
    returnsData = flattenStockReturnRows(returnsData);
  }

  let filtered = [...returnsData];

  if (filters.facilityId && filters.facilityId !== "ALL") {
    filtered = filtered.filter((row) => row.facility_id === filters.facilityId);
  }

  if (filters.status && filters.status !== "ALL") {
    filtered = filtered.filter((row) => (row.status || "PENDING").toUpperCase() === filters.status.toUpperCase());
  }

  if (filters.reason && filters.reason !== "ALL") {
    filtered = filtered.filter((row) => row.reason === filters.reason);
  }

  if (filters.search) {
    const q = filters.search.toLowerCase().trim();
    filtered = filtered.filter((row) => {
      const searchable = [
        row.id,
        row.return_id,
        row.return_slip_no,
        row.lot_no,
        row.medicine_name,
        row.brand_name,
        row.dosage,
        row.unit_of_measure,
        row.reason,
        row.facility?.facility_name,
        row.facility?.facility_code,
      ].filter(Boolean).join(" ").toLowerCase();
      return searchable.includes(q);
    });
  }

  return filtered;
}

export async function createStockReturn({
  stockReturnData = null,
  returnData = {},
  items = [],
  medicine = null,
  userProfile,
} = {}) {
  const isBhw = userProfile?.role === "BHW";
  const facilityCode = stockReturnData?.facility_code || returnData?.facility_code || (isBhw ? "BHW" : "CHO");
  const sharedReturnId =
    stockReturnData?.return_id ||
    stockReturnData?.return_slip_no ||
    returnData?.return_id ||
    generateReturnId(facilityCode);

  const sharedReason = stockReturnData?.reason || returnData?.reason || "EXCESS_STOCK";
  const sharedRemarks = stockReturnData?.remarks || returnData?.remarks || null;
  const sharedFacilityId = isBhw
    ? userProfile?.facility_id
    : (stockReturnData?.facility_id || returnData?.facility_id);

  // Collect all items to process
  const rawItems = (Array.isArray(stockReturnData?.items) && stockReturnData.items.length > 0)
    ? stockReturnData.items
    : (Array.isArray(items) && items.length > 0)
    ? items
    : [stockReturnData || returnData];

  const createdPayloads = [];

  for (const item of rawItems) {
    if (!item) continue;

    let resolvedCost = toMoneyNumber(item.unit_cost);
    if (resolvedCost <= 0) {
      const currentInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
      let invBatch = item.source_inventory_id
        ? currentInventory.find((inv) => inv.id === item.source_inventory_id)
        : null;
      if (!invBatch) {
        const cleanLot = normalizeLotNo(item.lot_no || item.batch_number);
        invBatch = currentInventory.find(
          (inv) =>
            inv.facility_id === sharedFacilityId &&
            normalizeLotNo(inv.batch_number || inv.lot_no) === cleanLot
        );
      }
      if (invBatch?.unit_cost && toMoneyNumber(invBatch.unit_cost) > 0) {
        resolvedCost = toMoneyNumber(invBatch.unit_cost);
      } else if (isTauriEnvironment() && (item.source_inventory_id || item.lot_no || item.batch_number)) {
        try {
          const db = await getSqliteDb();
          const cleanLot = normalizeLotNo(item.lot_no || item.batch_number);
          const rows = await db.select(
            "SELECT unit_cost FROM inventory WHERE id = ? OR (facility_id = ? AND UPPER(batch_number) = ?) LIMIT 1",
            [item.source_inventory_id || "", sharedFacilityId || "", cleanLot]
          );
          if (rows?.[0]?.unit_cost && toMoneyNumber(rows[0].unit_cost) > 0) {
            resolvedCost = toMoneyNumber(rows[0].unit_cost);
          }
        } catch {
          // SQLite unit_cost lookup failed — fall through to Supabase lookup.
        }
      }
      if (resolvedCost <= 0 && (await hasActiveAuthSession()) && (item.source_inventory_id || item.lot_no || item.batch_number)) {
        try {
          const cleanLot = normalizeLotNo(item.lot_no || item.batch_number);
          let q = supabase.from("inventory").select("unit_cost");
          if (item.source_inventory_id) {
            q = q.eq("id", item.source_inventory_id);
          } else {
            q = q.eq("facility_id", sharedFacilityId).ilike("batch_number", cleanLot);
          }
          const { data: invRows } = await q.limit(1);
          if (invRows?.[0]?.unit_cost && toMoneyNumber(invRows[0].unit_cost) > 0) {
            resolvedCost = toMoneyNumber(invRows[0].unit_cost);
          }
        } catch {
          // Remote unit_cost lookup failed — keep default resolvedCost.
        }
      }
    }

    const formValues = {
      ...(stockReturnData || returnData),
      ...item,
      unit_cost: resolvedCost,
      return_id: sharedReturnId,
      facility_id: sharedFacilityId,
      reason: item.reason || sharedReason,
      remarks: item.remarks || sharedRemarks,
      lot_no: item.lot_no || item.batch_number,
      medicine_name: item.medicine_name,
      brand_name: item.brand_name,
      dosage: item.dosage,
      unit_of_measure: item.unit_of_measure,
    };

    const payload = buildStockReturnPayload({
      formValues,
      medicine: medicine || item.medicine,
      userProfile,
      facilityCode,
    });

    // 1. Persist to Supabase first when online and authenticated so server validation/trigger
    // errors abort cleanly before mutating local inventory; fall back to outbox only on connectivity errors.
    let syncedToCloud = false;
    if (await hasActiveAuthSession()) {
      try {
        const { error } = await supabase.from("stock_returns").insert(payload);
        if (error) throw error;
        syncedToCloud = true;
      } catch (cloudErr) {
        if (!isConnectivityError(cloudErr)) {
          throw cloudErr;
        }
        console.warn("[stockReturnsService] Supabase insert offline/timed out, enqueuing to outbox:", cloudErr);
        await enqueueMutation({ mutationType: "INSERT", target: "stock_returns", payload });
      }
    } else {
      await enqueueMutation({ mutationType: "INSERT", target: "stock_returns", payload });
    }

    // 2. Deduct stock from source facility inventory locally
    await deductFacilityStockForReturn({
      facilityId: payload.facility_id,
      medicineId: payload.medicine_id,
      lotNo: payload.lot_no,
      sourceInventoryId: payload.source_inventory_id,
      quantity: payload.quantity,
    });

    // 3. Persist to SQLite if Tauri (including data_json for restoreSnapshotsFromSqlite)
    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        await db.execute(
          `INSERT OR REPLACE INTO stock_returns (
            id, return_id, facility_id, source_inventory_id, medicine_id, medicine_name, brand_name,
            dosage, unit_of_measure, lot_no, quantity, unit_cost, expiration_date, reason, status, remarks,
            submitted_by_id, submitted_at, confirmed_by_id, confirmed_at, created_at, updated_at, is_synced, data_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            payload.id,
            payload.return_id,
            payload.facility_id,
            payload.source_inventory_id || null,
            payload.medicine_id,
            payload.medicine_name,
            payload.brand_name,
            payload.dosage,
            payload.unit_of_measure,
            payload.lot_no,
            payload.quantity,
            payload.unit_cost,
            payload.expiration_date,
            payload.reason,
            payload.status,
            payload.remarks || null,
            payload.submitted_by_id,
            payload.submitted_at,
            payload.confirmed_by_id,
            payload.confirmed_at,
            payload.created_at,
            payload.updated_at,
            syncedToCloud ? 1 : 0,
            JSON.stringify(payload),
          ]
        );
      } catch (localWriteErr) {
        console.warn("[stockReturnsService] SQLite write error:", localWriteErr);
      }
    }

    createdPayloads.push(payload);
  }

  // 4. Update local snapshot for return batch
  // (Database trigger trg_handle_stock_return_lifecycle on public.stock_returns handles
  //  activity_logs recording and CHO pharmacist notifications automatically in PostgreSQL)
  if (createdPayloads.length > 0) {
    const currentSnapshot = flattenStockReturnRows(getSnapshot(STORAGE_KEYS.STOCK_RETURNS) || []);
    const newIds = new Set(createdPayloads.map((p) => p.id));
    saveSnapshot(STORAGE_KEYS.STOCK_RETURNS, [
      ...createdPayloads,
      ...currentSnapshot.filter((row) => !newIds.has(row.id)),
    ]);
  }

  return createdPayloads.length === 1 ? createdPayloads[0] : createdPayloads;
}

/**
 * Confirms receipt and acceptance of a stock return by CHO.
 * Re-integrates returned stock into CHO inventory under the return lot number.
 * If unexpired: places as ACTIVE so it is available for walk-in dispensing and other programs.
 * If expired: places as EXPIRED for condemnation protocol.
 */
export function normalizeStockReturnConfirmedAtIso(value) {
  if (!value) {
    return null;
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T12:00:00+08:00`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return trimmed;
}

export async function confirmStockReturn(returnId, confirmedByUserId = null, confirmedAt = null) {
  const nowIso = new Date().toISOString();
  const normalizedConfirmedAt = normalizeStockReturnConfirmedAtIso(confirmedAt);
  const effectiveConfirmedIso = normalizedConfirmedAt || nowIso;

  const updateFields = {
    status: "CONFIRMED",
    confirmed_by_id: confirmedByUserId,
    confirmed_at: effectiveConfirmedIso,
    updated_at: nowIso,
  };

  const updatePayload = {
    id: returnId,
    ...updateFields,
  };

  // 1. Update stock return record in SQLite
  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      await db.execute(
        `UPDATE stock_returns
         SET status = 'CONFIRMED',
             confirmed_by_id = ?, confirmed_at = ?,
             updated_at = ?
         WHERE id = ?`,
        [confirmedByUserId, effectiveConfirmedIso, nowIso, returnId]
      );
    } catch (err) {
      console.warn("[stockReturnsService] SQLite confirm error:", err);
    }
  }

  // 2. Update stock return record in Supabase or Outbox
  if (await hasActiveAuthSession()) {
    try {
      const { error } = await supabase
        .from("stock_returns")
        .update(updateFields)
        .eq("id", returnId);
      if (error) throw error;
    } catch (cloudErr) {
      if (!isConnectivityError(cloudErr)) {
        throw cloudErr;
      }
      await enqueueMutation({ mutationType: "UPDATE", target: "stock_returns", payload: updatePayload });
    }
  } else {
    await enqueueMutation({ mutationType: "UPDATE", target: "stock_returns", payload: updatePayload });
  }

  const currentSnapshot = flattenStockReturnRows(getSnapshot(STORAGE_KEYS.STOCK_RETURNS) || []);
  let returnRecord = currentSnapshot.find((row) => row.id === returnId || row.return_id === returnId || row.return_slip_no === returnId) || null;

  if (!returnRecord && isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      const rows = await db.select(
        `SELECT sr.*, f.facility_name, f.facility_code
         FROM stock_returns sr
         LEFT JOIN facilities f ON sr.facility_id = f.id
         WHERE sr.id = ? OR sr.return_id = ?`,
        [returnId, returnId]
      );
      if (Array.isArray(rows) && rows.length > 0) {
        returnRecord = {
          ...rows[0],
          facility: {
            id: rows[0].facility_id,
            facility_name: rows[0].facility_name || "Barangay Health Center",
            facility_code: rows[0].facility_code || "BHW",
          },
        };
      }
    } catch (sqliteFindErr) {
      console.warn("[stockReturnsService] SQLite fallback lookup error:", sqliteFindErr);
    }
  }

  saveSnapshot(
    STORAGE_KEYS.STOCK_RETURNS,
    currentSnapshot.map((row) => (row.id === returnId || row.return_id === returnId ? { ...row, ...updatePayload } : row))
  );

  // Strict architectural segregation: confirmed returns live exclusively in stock_returns.
  // Do not synthesize or inject phantom inv_ret_* rows into local commercial procurement inventory.
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("prds:stock-returns-changed", {
        detail: { returnId, status: "CONFIRMED" },
      })
    );
  }

  // Note: Confirmation notifications to the submitting BHW are emitted server-side by the
  // PostgreSQL trigger `trg_handle_stock_return_lifecycle` on `public.stock_returns`
  // (SECURITY DEFINER), avoiding client-side RLS errors for PHARMA_I users.
  return true;
}

// Backward-compatible alias
export const verifyStockReturn = confirmStockReturn;

export function calculateStockReturnKpis(returns = []) {
  const rows = flattenStockReturnRows(returns);
  const totalReturns = rows.length;
  let totalUnitsReturned = 0;
  let confirmedCount = 0;
  let pendingConfirmationCount = 0;
  let activeThisMonth = 0;

  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  const stationCounts = new Map();

  for (const row of rows) {
    if (row.status === "CONFIRMED" || row.status === "VERIFIED") {
      confirmedCount++;
    } else if (row.status === "PENDING" || !row.status) {
      pendingConfirmationCount++;
    }
    const activityDate = row.submitted_at || row.created_at || row.return_date;
    if (activityDate && String(activityDate).startsWith(currentMonthPrefix)) activeThisMonth++;

    const stationName = row.facility?.facility_name || "Unknown Facility";
    stationCounts.set(stationName, (stationCounts.get(stationName) || 0) + 1);
    totalUnitsReturned += toPositiveInt(row.quantity);
  }

  const topStations = Array.from(stationCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    totalReturns,
    totalUnitsReturned,
    confirmedCount,
    pendingConfirmationCount,
    verifiedCount: confirmedCount, // backward compat
    pendingVerificationCount: pendingConfirmationCount, // backward compat
    activeThisMonth,
    topStations,
  };
}

/**
 * Filters inventory rows to active, non-disposed commercial stock items
 * eligible for return from the specified facility.
 */
export function filterReturnableInventoryRows(rows = [], facilityId = null) {
  return (rows || []).filter(
    (item) =>
      (!facilityId || item?.facility_id === facilityId) &&
      Number(item?.quantity) > 0 &&
      !isDisposedLot(item) &&
      isCommercialInventoryRow(item)
  );
}

/**
 * Replaces the cached snapshot rows for the given facilityId (or all facilities if null)
 * with freshly fetched live inventory rows.
 */
export function mergeFacilityInventorySnapshot(existingRows = [], freshRows = [], facilityId = null) {
  const existingById = new Map(
    (existingRows || []).filter((item) => item?.id).map((item) => [String(item.id), item])
  );
  const cleanFresh = (Array.isArray(freshRows) ? freshRows : []).map((row) => {
    const prev = row?.id ? existingById.get(String(row.id)) : null;
    return prev ? { ...prev, ...row } : row;
  });
  if (!facilityId) {
    return cleanFresh;
  }
  const others = (existingRows || []).filter((item) => item?.facility_id !== facilityId);
  return [...others, ...cleanFresh];
}

/**
 * Fetches live returnable inventory batches for a specific facility (or all facilities)
 * from Supabase when online, updating local snapshots/SQLite, and falling back to
 * SQLite / snapshot storage when offline.
 */
export async function fetchLiveReturnableInventory(
  { facilityId = null } = {},
  deps = {}
) {
  const online = deps.isOnline ? deps.isOnline() : isCurrentNetworkOnline();
  const client = deps.supabase || supabase;
  const readSnapshot = deps.getSnapshot || getSnapshot;
  const writeSnapshot = deps.saveSnapshot || saveSnapshot;
  const checkTauri = deps.isTauriEnvironment || isTauriEnvironment;
  const openSqlite = deps.getSqliteDb || getSqliteDb;

  const existingSnapshot = readSnapshot(STORAGE_KEYS.INVENTORY, []) || [];

  if (online && client) {
    try {
      let query = client
        .from("inventory")
        .select(
          `
          id, facility_id, medicine_id, quantity, batch_number, po_number, unit_cost,
          date_received, expiration_date, origin_facility_id, intake_type, return_reason,
          status, disposed_at, brand_name, supplier_name, updated_at,
          medicine:medicines(id, generic_name, dosage, unit_of_measure)
        `
        )
        .gt("quantity", 0)
        .order("expiration_date", { ascending: true });

      if (facilityId) {
        query = query.eq("facility_id", facilityId);
      }

      const { data, error } = await query;
      if (error) throw error;

      const filteredRows = filterReturnableInventoryRows(data || [], facilityId);
      const mergedInventory = mergeFacilityInventorySnapshot(existingSnapshot, filteredRows, facilityId);
      writeSnapshot(STORAGE_KEYS.INVENTORY, mergedInventory);

      if (checkTauri() && filteredRows.length > 0) {
        try {
          const db = await openSqlite();
          await batchUpsertSqliteRecords(db, "inventory", filteredRows);
        } catch (sqliteSyncErr) {
          console.warn("[stockReturnsService] Non-fatal SQLite inventory cache sync:", sqliteSyncErr);
        }
      }

      return {
        rows: filteredRows,
        allInventory: mergedInventory,
        source: "remote",
      };
    } catch (remoteErr) {
      console.warn("[stockReturnsService] Live inventory fetch failed, falling back locally:", remoteErr);
    }
  }

  let localRows = [];
  if (checkTauri()) {
    try {
      const db = await openSqlite();
      const sql = facilityId
        ? "SELECT id, facility_id, medicine_id, quantity, batch_number, po_number, unit_cost, date_received, expiration_date, origin_facility_id, intake_type, return_reason, status, disposed_at, brand_name, supplier_name, data_json FROM inventory WHERE facility_id = ? AND quantity > 0 ORDER BY expiration_date ASC"
        : "SELECT id, facility_id, medicine_id, quantity, batch_number, po_number, unit_cost, date_received, expiration_date, origin_facility_id, intake_type, return_reason, status, disposed_at, brand_name, supplier_name, data_json FROM inventory WHERE quantity > 0 ORDER BY expiration_date ASC";
      const sqliteRows = await db.select(sql, facilityId ? [facilityId] : []);
      if (Array.isArray(sqliteRows) && sqliteRows.length > 0) {
        localRows = sqliteRows.map((r) => {
          let parsed = {};
          try {
            parsed = r.data_json ? JSON.parse(r.data_json) : {};
          } catch {
            // Invalid data_json — rely on normalized SQLite columns.
          }
          return { ...parsed, ...r };
        });
      }
    } catch (sqliteErr) {
      console.warn("[stockReturnsService] SQLite inventory fallback failed:", sqliteErr);
    }
  }

  const candidateRows = localRows.length > 0 ? localRows : existingSnapshot;
  const filteredLocal = filterReturnableInventoryRows(candidateRows, facilityId);
  const mergedLocal = localRows.length > 0
    ? mergeFacilityInventorySnapshot(existingSnapshot, filteredLocal, facilityId)
    : existingSnapshot;

  return {
    rows: filteredLocal,
    allInventory: mergedLocal,
    source: "local",
  };
}

