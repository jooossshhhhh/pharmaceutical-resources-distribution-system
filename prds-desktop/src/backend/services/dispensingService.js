import { supabase } from "../client/supabase.js";
import { dataClient } from "../client/dataClient.js";
import { isConnectivityError } from "../client/networkErrorUtils.js";
import { isCurrentNetworkOnline } from "../sync/networkStatus.js";
import { enqueueMutation } from "../sync/outboxQueue.js";
import { fetchAllRows } from "../sync/syncUtils.js";
import { getSnapshot, saveSnapshot, STORAGE_KEYS } from "../database/snapshotStore.js";
import { getSqliteDb, isTauriEnvironment } from "../database/sqliteClient.js";
import { restoreSupabaseSessionIfAvailable } from "./auth/authSessionRestore.js";
import { isChoFacility } from "../../shared/utils/facilityUtils.js";
import { isDisposedLot } from "../../shared/utils/inventoryUtils.js";
import {
  allocateWalkInInventoryFefo,
  buildWalkInRpcPayload,
  FOLLOW_UP_ACTIONS,
  getMonthRangeIso,
  getPatientDispensingStatus,
  getPatientMonthlyClaimsBreakdown,
  normalizeBacklogDispenseDateIso,
} from "../../shared/utils/dispensingUtils.js";

const DISPENSING_SELECT = `
  id,
  dispensing_transaction_id,
  facility_id,
  medicine_id,
  inventory_id,
  quantity,
  needed_quantity,
  unit_cost_at_dispense,
  total_cost_at_dispense,
  prescribed_by,
  follow_up_action,
  follow_up_date,
  is_manual_record,
  record_type,
  manual_dispensed_by,
  dispensing_type,
  dispense_date,
  voided_at,
  void_reason,
  medicine:medicines(id, generic_name, dosage, unit_of_measure),
  patient:patients(
    id,
    patient_code,
    first_name,
    middle_name,
    last_name,
    suffix,
    gender,
    date_of_birth,
    patient_category,
    patient_category_other,
    contact_number,
    address,
    facility:facilities!patients_facility_id_fkey(id, facility_name, facility_code)
  ),
  dispenser:profiles!medicine_dispensing_dispensed_by_fkey(id, first_name, last_name, role),
  dispensing_facility:facilities!medicine_dispensing_facility_id_fkey(id, facility_name, facility_code),
  referred_facility:facilities!medicine_dispensing_referred_facility_id_fkey(id, facility_name, facility_code),
  batch:inventory!medicine_dispensing_inventory_id_fkey(id, batch_number, expiration_date, unit_cost, brand_name)
`;

const withTimeout = (promise, timeoutMs = 3500) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Dispensing query timed out after ${timeoutMs}ms`)), timeoutMs);
    }),
  ]);

const normalizeMedicineRecord = (m) => {
  if (!m) return null;
  let cats = [];
  if (Array.isArray(m.categories)) {
    cats = m.categories;
  } else if (typeof m.categories_json === "string") {
    try {
      cats = JSON.parse(m.categories_json);
    } catch {
      // Invalid categories_json — treat as uncategorized.
    }
  }
  return { ...m, categories: cats };
};

const resolveTargetFacilityAndMatcher = (facilityId, cachedFacilities = []) => {
  const choFacility =
    (cachedFacilities || []).find(
      (f) =>
        f.facility_code === "CHO-NAGA" ||
        f.facility_code === "CHO" ||
        f.facility_type === "CHO" ||
        isChoFacility(f)
    ) || null;

  const choUuid = (choFacility?.id || "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad").toLowerCase();

  const isTargetCho =
    facilityId === "CHO" ||
    facilityId === "CHO-NAGA" ||
    String(facilityId).toLowerCase() === choUuid ||
    isChoFacility(facilityId) ||
    Boolean(choFacility && (choFacility.id === facilityId || choFacility.facility_code === facilityId));

  const resolvedFacilityId = isTargetCho
    ? choFacility?.id || "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad"
    : facilityId;

  const matchesFacility = (row) => {
    if (!resolvedFacilityId) return true;
    const rowFacId = String(row.facility_id || row.facility?.id || "").toLowerCase();
    const targetId = String(resolvedFacilityId).toLowerCase();
    const rawFacId = String(facilityId).toLowerCase();

    if (rowFacId === targetId || rowFacId === rawFacId) return true;

    if (isTargetCho) {
      if (
        rowFacId === choUuid ||
        rowFacId === "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad" ||
        rowFacId === "cho" ||
        rowFacId === "cho-naga"
      ) {
        return true;
      }
      if (choFacility && rowFacId === String(choFacility.id).toLowerCase()) return true;
      if (row.facility && isChoFacility(row.facility)) return true;
    }
    return false;
  };

  return {
    choFacility,
    choUuid,
    isTargetCho,
    resolvedFacilityId,
    matchesFacility,
  };
};

const mergeInventoryLot = (existing = {}, row = {}) => {
  let parsedData = null;
  if (row.data_json && typeof row.data_json === "string") {
    try {
      parsedData = JSON.parse(row.data_json);
    } catch {
      // Malformed row data_json — ignore cached metadata.
    }
  } else if (existing.data_json && typeof existing.data_json === "string") {
    try {
      parsedData = JSON.parse(existing.data_json);
    } catch {
      // Malformed existing data_json — ignore cached metadata.
    }
  }

  return {
    ...existing,
    ...row,
    facility: row.facility || parsedData?.facility || existing.facility || null,
    medicine: row.medicine || parsedData?.medicine || existing.medicine || null,
  };
};

const hydrateAndSortFacilityLots = ({
  rawLots = [],
  cachedMedicines = [],
  cachedFacilities = [],
  isTargetCho = false,
  choFacility = null,
  matchesFacility,
}) => {
  const medMap = new Map((cachedMedicines || []).map((m) => [m.id, normalizeMedicineRecord(m)]));
  const facMap = new Map((cachedFacilities || []).map((f) => [f.id, f]));

  const scopedLots = (rawLots || [])
    .filter((lot) => lot && (matchesFacility ? matchesFacility(lot) : true))
    .filter((lot) => !isDisposedLot(lot) && lot.status !== "DISPOSED");

  const hydratedLots = scopedLots.map((item) => {
    let parsedData = null;
    if (item.data_json && typeof item.data_json === "string") {
      try {
        parsedData = JSON.parse(item.data_json);
      } catch {
        // Malformed item data_json — fall back to top-level lot columns.
      }
    }

    const baseMed =
      (item.medicine && item.medicine.generic_name && item.medicine.generic_name !== "Medicine"
        ? item.medicine
        : null) ||
      (parsedData?.medicine && parsedData.medicine.generic_name && parsedData.medicine.generic_name !== "Medicine"
        ? parsedData.medicine
        : null) ||
      (item.medicine_id ? medMap.get(item.medicine_id) : null) ||
      item.medicine ||
      null;

    const parsedCategories = Array.isArray(baseMed?.categories)
      ? baseMed.categories
      : typeof baseMed?.categories_json === "string"
        ? (() => {
            try {
              return JSON.parse(baseMed.categories_json);
            } catch {
              return [];
            }
          })()
        : [];

    const medicineObj = baseMed
      ? {
          ...baseMed,
          brand_name: item.brand_name || baseMed.brand_name || "",
          categories: parsedCategories,
        }
      : item.medicine_id
        ? {
            id: item.medicine_id,
            generic_name: item.brand_name || "Medicine",
            brand_name: item.brand_name || "",
            dosage: item.dosage || "",
            unit_of_measure: item.unit_of_measure || "unit",
            categories: [],
          }
        : null;

    const facilityObj =
      item.facility ||
      parsedData?.facility ||
      (item.facility_id ? facMap.get(item.facility_id) : null) ||
      (isTargetCho ? choFacility : null) ||
      null;

    return {
      ...item,
      facility: facilityObj,
      medicine: medicineObj,
      quantity: Number(item.quantity || 0),
    };
  });

  return hydratedLots
    .filter((lot) => lot.medicine && lot.medicine_id)
    .sort((a, b) => {
      const expA = a.expiration_date || "";
      const expB = b.expiration_date || "";
      if (expA !== expB) return expA.localeCompare(expB);
      const recA = a.date_received || "";
      const recB = b.date_received || "";
      if (recA !== recB) return recA.localeCompare(recB);
      return String(a.id || "").localeCompare(String(b.id || ""));
    });
};

export const getSyncSnapshotWalkInInventory = (facilityId) => {
  if (!facilityId) return [];
  const cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
  const cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
  const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  if (!Array.isArray(cachedInventory) || cachedInventory.length === 0) return [];

  const { choFacility, isTargetCho, matchesFacility } = resolveTargetFacilityAndMatcher(
    facilityId,
    cachedFacilities
  );

  return hydrateAndSortFacilityLots({
    rawLots: cachedInventory,
    cachedMedicines,
    cachedFacilities,
    isTargetCho,
    choFacility,
    matchesFacility,
  });
};

export const getLocalWalkInInventory = async (facilityId) => {
  if (!facilityId) return [];

  let cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
  let cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
  const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  let sqliteLots = [];

  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      const [facRes, medRes, invRes] = await Promise.allSettled([
        db.select("SELECT * FROM facilities"),
        db.select("SELECT * FROM medicines"),
        db.select("SELECT * FROM inventory"),
      ]);

      if (facRes.status === "fulfilled" && Array.isArray(facRes.value) && facRes.value.length > 0) {
        cachedFacilities = facRes.value;
        saveSnapshot(STORAGE_KEYS.FACILITIES, facRes.value);
      }
      if (medRes.status === "fulfilled" && Array.isArray(medRes.value) && medRes.value.length > 0) {
        cachedMedicines = medRes.value.map(normalizeMedicineRecord);
        saveSnapshot(STORAGE_KEYS.MEDICINES, cachedMedicines);
      }
      if (invRes.status === "fulfilled" && Array.isArray(invRes.value) && invRes.value.length > 0) {
        sqliteLots = invRes.value;
      }
    } catch (dbErr) {
      console.warn("Could not query local SQLite for fast dispensing inventory:", dbErr);
    }
  }

  const { choFacility, isTargetCho, matchesFacility } = resolveTargetFacilityAndMatcher(
    facilityId,
    cachedFacilities
  );

  const lotMap = new Map();
  (cachedInventory || []).forEach((row) => {
    if (row && row.id) {
      lotMap.set(row.id, mergeInventoryLot({}, row));
    }
  });
  (sqliteLots || []).forEach((row) => {
    if (row && row.id) {
      const existing = lotMap.get(row.id) || {};
      lotMap.set(row.id, mergeInventoryLot(existing, row));
    }
  });

  const hydrated = hydrateAndSortFacilityLots({
    rawLots: Array.from(lotMap.values()),
    cachedMedicines,
    cachedFacilities,
    isTargetCho,
    choFacility,
    matchesFacility,
  });

  if (hydrated.length > 0) {
    const allSnapshotInv = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    const resultIdMap = new Map(hydrated.map((r) => [r.id, r]));
    const updatedFullInv = [
      ...hydrated,
      ...allSnapshotInv.filter((inv) => !resultIdMap.has(inv.id)),
    ];
    saveSnapshot(STORAGE_KEYS.INVENTORY, updatedFullInv);
  }

  return hydrated;
};

export const getWalkInInventory = async (facilityId) => {
  if (!facilityId) {
    return [];
  }

  // 1. Gather reference caches and local SQLite baseline first (zero network latency)
  let cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
  let cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
  let cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  let sqliteLots = [];

  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      const [facRes, medRes, invRes] = await Promise.allSettled([
        db.select("SELECT * FROM facilities"),
        db.select("SELECT * FROM medicines"),
        db.select("SELECT * FROM inventory"),
      ]);

      if (facRes.status === "fulfilled" && Array.isArray(facRes.value) && facRes.value.length > 0) {
        cachedFacilities = facRes.value;
        saveSnapshot(STORAGE_KEYS.FACILITIES, facRes.value);
      }
      if (medRes.status === "fulfilled" && Array.isArray(medRes.value) && medRes.value.length > 0) {
        cachedMedicines = medRes.value.map(normalizeMedicineRecord);
        saveSnapshot(STORAGE_KEYS.MEDICINES, cachedMedicines);
      }
      if (invRes.status === "fulfilled" && Array.isArray(invRes.value) && invRes.value.length > 0) {
        sqliteLots = invRes.value;
        if (!cachedInventory || cachedInventory.length === 0) {
          cachedInventory = invRes.value;
        }
      }
    } catch (dbErr) {
      console.warn("Could not load reference tables from SQLite:", dbErr);
    }
  }

  const { choFacility, isTargetCho, resolvedFacilityId, matchesFacility } =
    resolveTargetFacilityAndMatcher(facilityId, cachedFacilities);

  // 2. Fetch from Supabase if online (with strict timeouts so network/locks never hang UI)
  let onlineLots = null;
  const isOnline = isCurrentNetworkOnline();
  if (isOnline) {
    try {
      await withTimeout(restoreSupabaseSessionIfAvailable(), 2000).catch(() => {});

      const runOnlineInventoryQuery = async (filterByFacility = true) => {
        let query = supabase.from("inventory").select(`
          id,
          facility_id,
          medicine_id,
          quantity,
          batch_number,
          po_number,
          unit_cost,
          brand_name,
          supplier_name,
          intake_type,
          return_reason,
          status,
          date_received,
          expiration_date,
          updated_at,
          facility:facilities!inventory_facility_id_fkey(id, facility_name, facility_code),
          medicine:medicines(id, generic_name, dosage, unit_of_measure, categories)
        `);
        if (filterByFacility && resolvedFacilityId) {
          query = query.eq("facility_id", resolvedFacilityId);
        }
        let result = await withTimeout(
          query
            .order("expiration_date", { ascending: true })
            .order("date_received", { ascending: true }),
          3500
        );

        if (
          result.error &&
          (result.error.code === "42703" ||
            result.error.code === "PGRST204" ||
            result.error.code === "PGRST200" ||
            result.error.code === "PGRST201" ||
            String(result.error.message || "").toLowerCase().includes("does not exist") ||
            String(result.error.message || "").toLowerCase().includes("relationship") ||
            String(result.error.message || "").toLowerCase().includes("column"))
        ) {
          let fallbackQuery = supabase.from("inventory").select(`
            id,
            facility_id,
            medicine_id,
            quantity,
            batch_number,
            date_received,
            expiration_date,
            status,
            updated_at,
            facility:facilities!inventory_facility_id_fkey(id, facility_name, facility_code),
            medicine:medicines(id, generic_name, dosage, unit_of_measure, categories)
          `);
          if (filterByFacility && resolvedFacilityId) {
            fallbackQuery = fallbackQuery.eq("facility_id", resolvedFacilityId);
          }
          result = await withTimeout(
            fallbackQuery
              .order("expiration_date", { ascending: true })
              .order("date_received", { ascending: true }),
            3500
          );
        }

        if (result.error) {
          let flatQuery = supabase
            .from("inventory")
            .select(
              "id, facility_id, medicine_id, quantity, batch_number, po_number, unit_cost, brand_name, supplier_name, intake_type, return_reason, status, date_received, expiration_date, updated_at"
            );
          if (filterByFacility && resolvedFacilityId) {
            flatQuery = flatQuery.eq("facility_id", resolvedFacilityId);
          }
          result = await withTimeout(
            flatQuery
              .order("expiration_date", { ascending: true })
              .order("date_received", { ascending: true }),
            3500
          );
        }

        return result;
      };

      let result = await runOnlineInventoryQuery(true);

      // If filtered query returned empty or errored, fall back to unfiltered inventory fetch (matching inventoryData.js)
      if (result.error || !Array.isArray(result.data) || result.data.length === 0) {
        const broadResult = await runOnlineInventoryQuery(false).catch(() => null);
        if (broadResult && !broadResult.error && Array.isArray(broadResult.data) && broadResult.data.length > 0) {
          result = {
            data: broadResult.data.filter(matchesFacility),
            error: null,
          };
        }
      }

      if (!result.error && Array.isArray(result.data)) {
        onlineLots = result.data;
      }
    } catch (err) {
      console.warn("Online inventory fetch for dispensing failed or timed out, falling back to local:", err);
    }
  }

  // 3. Combine all sources ensuring local SQLite and snapshot cache items are always included
  const lotMap = new Map();

  // 3a. Start with snapshot cache (which already has rich .medicine and .facility)
  (cachedInventory || []).forEach((row) => {
    if (row && row.id) {
      lotMap.set(row.id, mergeInventoryLot({}, row));
    }
  });

  // 3b. Overlay/enrich with local SQLite rows (desktop offline/local source of truth)
  (sqliteLots || []).forEach((row) => {
    if (row && row.id) {
      const existing = lotMap.get(row.id) || {};
      lotMap.set(row.id, mergeInventoryLot(existing, row));
    }
  });

  // 3c. Overlay with online Supabase rows if available
  (onlineLots || []).forEach((row) => {
    if (row && row.id) {
      const existing = lotMap.get(row.id) || {};
      lotMap.set(row.id, mergeInventoryLot(existing, row));
    }
  });

  const combinedLots = Array.from(lotMap.values());

  // Ensure medicines and facilities caches are refreshed when online (bounded by timeout)
  if (isOnline && (!cachedMedicines.length || !cachedFacilities.length || onlineLots !== null)) {
    try {
      const [remoteMedsRes, remoteFacsRes] = await withTimeout(
        Promise.all([
          supabase
            .from("medicines")
            .select("id, generic_name, dosage, unit_of_measure, categories")
            .order("generic_name", { ascending: true }),
          supabase
            .from("facilities")
            .select("id, facility_name, facility_code, facility_type, status, address")
            .eq("status", "ACTIVE"),
        ]),
        3000
      );

      if (remoteMedsRes?.data && remoteMedsRes.data.length > 0) {
        cachedMedicines = remoteMedsRes.data;
        saveSnapshot(STORAGE_KEYS.MEDICINES, remoteMedsRes.data);
      }
      if (remoteFacsRes?.data && remoteFacsRes.data.length > 0) {
        cachedFacilities = remoteFacsRes.data;
        saveSnapshot(STORAGE_KEYS.FACILITIES, remoteFacsRes.data);
      }
    } catch (catErr) {
      console.warn("Could not refresh medicines/facilities catalog for dispensing:", catErr);
    }
  }

  // 4. Hydrate and sort facility lots
  const hydratedLots = hydrateAndSortFacilityLots({
    rawLots: combinedLots,
    cachedMedicines,
    cachedFacilities,
    isTargetCho,
    choFacility,
    matchesFacility,
  });

  // 5. Return sorted FEFO candidates strictly scoped to target facility with valid medicines
  // Note: confirmed returns are restored at the database layer; avoid synthesizing inv_ret_* client lots.
  const resultLots = hydratedLots;

  // Update snapshot cache if we enriched or discovered valid lots
  if (resultLots.length > 0) {
    const allSnapshotInv = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    const resultIdMap = new Map(resultLots.map((r) => [r.id, r]));
    const updatedFullInv = [
      ...resultLots,
      ...allSnapshotInv.filter((inv) => !resultIdMap.has(inv.id)),
    ];
    saveSnapshot(STORAGE_KEYS.INVENTORY, updatedFullInv);
  }

  return resultLots;
};

const getLocalTodayDateKey = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getFacilityMedicineStockOverview = async ({ facilityId, medicineIds = [] } = {}) => {
  if (!facilityId || medicineIds.length === 0) {
    return [];
  }

  const choUuid = "0b7e2eaa-1072-4fb1-8e14-d6fb46097aad";
  const resolvedFacilityId =
    facilityId === "CHO" || facilityId === "CHO-NAGA" ? choUuid : facilityId;
  const todayStr = getLocalTodayDateKey();

  const isOnline = isCurrentNetworkOnline();
  if (isOnline) {
    try {
      await restoreSupabaseSessionIfAvailable().catch(() => {});
      const { data, error } = await supabase
        .from("inventory")
        .select("id, medicine_id, quantity, batch_number, expiration_date")
        .eq("facility_id", resolvedFacilityId)
        .in("medicine_id", medicineIds)
        .eq("status", "ACTIVE")
        .neq("intake_type", "RETURN")
        .gt("quantity", 0)
        .gt("expiration_date", todayStr)
        .order("expiration_date", { ascending: true });

      if (!error && data) {
        return data;
      }
    } catch (err) {
      console.warn("Online stock overview fetch failed, falling back to snapshot:", err);
    }
  }

  // SQLite fallback in Tauri
  if (isTauriEnvironment()) {
    try {
      const db = await getSqliteDb();
      const placeholders = medicineIds.map(() => "?").join(",");
      const rows = await db.select(
        `SELECT id, medicine_id, quantity, batch_number, expiration_date FROM inventory WHERE (facility_id = ? OR facility_id = ?) AND medicine_id IN (${placeholders}) AND COALESCE(status, 'ACTIVE') = 'ACTIVE' AND COALESCE(intake_type, 'PROCUREMENT') <> 'RETURN' AND quantity > 0 AND (expiration_date IS NULL OR expiration_date > ?) ORDER BY expiration_date ASC`,
        [resolvedFacilityId, facilityId, ...medicineIds, todayStr]
      );
      if (Array.isArray(rows) && rows.length > 0) {
        return rows;
      }
    } catch (e) {
      console.warn("SQLite stock overview fetch error:", e);
    }
  }

  const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  return cachedInventory
    .filter(
      (inv) =>
        (!facilityId ||
          String(inv.facility_id) === String(resolvedFacilityId) ||
          String(inv.facility_id) === String(facilityId)) &&
        medicineIds.includes(inv.medicine_id) &&
        String(inv.status || "ACTIVE").toUpperCase() === "ACTIVE" &&
        String(inv.intake_type || "PROCUREMENT").toUpperCase() !== "RETURN" &&
        Number(inv.quantity) > 0 &&
        (!inv.expiration_date || inv.expiration_date > todayStr)
    )
    .sort((a, b) => (a.expiration_date || "").localeCompare(b.expiration_date || ""));
};

export const searchDispensingPatients = async ({ facilityId = null, keyword = "" } = {}) => {
  const isOnline = isCurrentNetworkOnline();
  if (isOnline) {
    try {
      let query = supabase.from("patients").select(`
        id,
        patient_code,
        first_name,
        middle_name,
        last_name,
        suffix,
        gender,
        date_of_birth,
        contact_number,
        address,
        patient_category,
        patient_category_other,
        created_at,
        facility_id,
        facility:facilities!patients_facility_id_fkey(id, facility_name, facility_code)
      `);

      query = query.is("archived_at", null);

      if (facilityId) {
        query = query.eq("facility_id", facilityId);
      }

      const term = (keyword || "").trim();

      if (term) {
        term
          .replace(/[%,()]/g, " ")
          .split(/\s+/)
          .filter(Boolean)
          .forEach((part) => {
            query = query.or(
              [
                `first_name.ilike.%${part}%`,
                `middle_name.ilike.%${part}%`,
                `last_name.ilike.%${part}%`,
                `patient_code.ilike.%${part}%`,
              ].join(",")
            );
          });
      }

      const { data, error } = await query.order("first_name", { ascending: true }).limit(25);
      if (!error && data) {
        return data;
      }
    } catch (err) {
      console.warn("Online patient search failed, falling back to snapshot:", err);
    }
  }

  // Fallback to local snapshot
  const cachedPatients = getSnapshot(STORAGE_KEYS.PATIENTS, []);
  const term = (keyword || "").toLowerCase().trim();

  return cachedPatients
    .filter((p) => {
      if (facilityId && String(p.facility_id) !== String(facilityId)) return false;
      if (!term) return true;
      const fullName = `${p.first_name || ""} ${p.middle_name || ""} ${p.last_name || ""} ${p.patient_code || ""}`.toLowerCase();
      return fullName.includes(term);
    })
    .slice(0, 25);
};

export const getPatientClaimStatus = async (patientId) => {
  const isOnline = isCurrentNetworkOnline();
  if (isOnline) {
    try {
      const { data, error } = await supabase.rpc("get_patient_monthly_claim_status", {
        p_patient_id: patientId,
      });
      if (!error && data !== undefined) {
        return Boolean(data?.claimed_this_month);
      }
    } catch (err) {
      console.warn("Online claim status RPC failed, falling back to snapshot:", err);
    }
  }

  const { start } = getMonthRangeIso();
  const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
  const claimed = cachedDispensing.some(
    (d) =>
      String(d.patient_id || d.patient?.id) === String(patientId) &&
      !d.voided_at &&
      d.record_type !== "HISTORY_ONLY" &&
      d.record_type !== "BARANGAY_DISPENSING_LOG" &&
      !d.is_manual_record &&
      (d.dispense_date || "") >= start
  );
  return claimed;
};

export const getPatientsMonthlyClaimOverview = async (
  patientIds,
  { currentFacilityId = null, isBhw = false, today = getLocalTodayDateKey() } = {}
) => {
  if (!patientIds || patientIds.length === 0) {
    return new Map();
  }

  const { start } = getMonthRangeIso();
  let claimRows = [];
  const isOnline = isCurrentNetworkOnline();

  if (isOnline) {
    try {
      const { data, error } = await supabase
        .from("medicine_dispensing")
        .select(`
          id,
          patient_id,
          facility_id,
          medicine_id,
          dispensing_transaction_id,
          quantity,
          needed_quantity,
          follow_up_action,
          follow_up_date,
          referred_facility_id,
          dispense_date,
          prescribed_by,
          record_type,
          is_manual_record,
          medicine:medicines(id, generic_name, dosage, unit_of_measure),
          referred_facility:facilities!medicine_dispensing_referred_facility_id_fkey(id, facility_name)
        `)
        .in("patient_id", patientIds)
        .is("voided_at", null)
        .gte("dispense_date", start);

      if (!error && data) {
        claimRows = data;
      }
    } catch (err) {
      console.warn("Online patient claim overview check failed, falling back to snapshot:", err);
    }
  }

  // Always merge local unsynced/queued dispensing records (e.g. `id: "disp-..."`) with any
  // online rows so a partially-claimed patient with a pending offline Visit 2 is never allowed
  // to bypass the monthly claim cap before the outbox drains.
  const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
  const localMatchingRows = (Array.isArray(cachedDispensing) ? cachedDispensing : []).filter(
    (d) =>
      patientIds.includes(d.patient_id || d.patient?.id) &&
      !d.voided_at &&
      (d.dispense_date || "") >= start
  );
  if (claimRows.length === 0) {
    claimRows = localMatchingRows;
  } else if (localMatchingRows.length > 0) {
    const remoteRowIds = new Set(claimRows.map((r) => String(r?.id || "")));
    const remoteTxIds = new Set(
      claimRows.map((r) => String(r?.dispensing_transaction_id || "")).filter(Boolean)
    );
    for (const localRow of localMatchingRows) {
      const localId = String(localRow?.id || "");
      const localTxId = String(localRow?.dispensing_transaction_id || "");
      if (
        !remoteRowIds.has(localId) &&
        (!localTxId || !remoteTxIds.has(localTxId))
      ) {
        claimRows.push(localRow);
      }
    }
  }

  const overviewMap = new Map();
  patientIds.forEach((pid) => {
    const breakdown = getPatientMonthlyClaimsBreakdown(claimRows, pid);
    const status = getPatientDispensingStatus({
      claimsBreakdown: breakdown,
      today,
      currentFacilityId,
      isBhw,
    });
    overviewMap.set(pid, {
      breakdown,
      status,
      isBlocked: status.isBlocked,
      hasPartial: breakdown.some((b) => !b.is_completed),
    });
  });

  return overviewMap;
};

export const getPatientActiveMonthlyClaims = async (patientId, options = {}) => {
  if (!patientId) {
    return {
      breakdown: [],
      hasPartial: false,
      isBlocked: false,
      status: getPatientDispensingStatus({ claimsBreakdown: [] }),
    };
  }

  const overview = await getPatientsMonthlyClaimOverview([patientId], options);
  return (
    overview.get(patientId) || {
      breakdown: [],
      hasPartial: false,
      isBlocked: false,
      status: getPatientDispensingStatus({ claimsBreakdown: [] }),
    }
  );
};

export const getClaimedPatientIds = async (patientIds, options = {}) => {
  if (!patientIds || patientIds.length === 0) {
    return [];
  }

  const overview = await getPatientsMonthlyClaimOverview(patientIds, options);
  const blockedIds = [];
  overview.forEach((value, pid) => {
    if (value.isBlocked) {
      blockedIds.push(pid);
    }
  });
  return blockedIds;
};

export const updateDispensingFollowUp = async ({
  dispensingIds = [],
  patientId,
  followUpAction,
  followUpDate = null,
  referredFacilityId = null,
}) => {
  if (!followUpAction) {
    throw new Error("Follow-up action is required.");
  }

  if (followUpAction === FOLLOW_UP_ACTIONS.schedule && !followUpDate) {
    throw new Error("Follow-up date is required when scheduling a return to CHO.");
  }

  if (followUpAction === FOLLOW_UP_ACTIONS.refer && !referredFacilityId) {
    throw new Error("Please select a Barangay Health Center to refer the patient to.");
  }

  const isOnline = isCurrentNetworkOnline();
  const updatePayload = {
    follow_up_action: followUpAction,
    follow_up_date: followUpAction === FOLLOW_UP_ACTIONS.schedule ? followUpDate : null,
    referred_facility_id: followUpAction === FOLLOW_UP_ACTIONS.refer ? referredFacilityId : null,
  };

  let shouldQueueOffline = !isOnline;

  if (isOnline) {
    let query = supabase.from("medicine_dispensing").update(updatePayload);
    if (dispensingIds.length > 0) {
      query = query.in("id", dispensingIds);
    } else if (patientId) {
      const { start } = getMonthRangeIso();
      query = query
        .eq("patient_id", patientId)
        .is("voided_at", null)
        .gte("dispense_date", start);
    } else {
      throw new Error("No dispensing record or patient identified to update.");
    }

    const { error } = await query;
    if (error) {
      if (isConnectivityError(error)) {
        shouldQueueOffline = true;
      } else {
        throw error;
      }
    }
  }

  // Optimistically update local snapshot store
  try {
    const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
    const cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    const facilityMap = new Map(cachedFacilities.map((f) => [String(f.id), f]));

    const targetFacility = referredFacilityId ? facilityMap.get(String(referredFacilityId)) : null;
    const matchedRecordIds = [];

    const updatedDispensing = cachedDispensing.map((record) => {
      const matchesId = dispensingIds.length > 0 && dispensingIds.includes(record.id);
      const matchesPatient =
        !dispensingIds.length &&
        patientId &&
        String(record.patient_id || record.patient?.id) === String(patientId);

      if (matchesId || matchesPatient) {
        if (record.id && !String(record.id).startsWith("disp-")) {
          matchedRecordIds.push(record.id);
        }
        return {
          ...record,
          follow_up_action: updatePayload.follow_up_action,
          follow_up_date: updatePayload.follow_up_date,
          referred_facility_id: updatePayload.referred_facility_id,
          referred_facility: targetFacility
            ? { id: targetFacility.id, facility_name: targetFacility.facility_name }
            : null,
        };
      }
      return record;
    });

    saveSnapshot(STORAGE_KEYS.DISPENSING, updatedDispensing);

    if (shouldQueueOffline) {
      const idsToQueue = dispensingIds.length > 0 ? dispensingIds : matchedRecordIds;
      for (const id of idsToQueue) {
        if (id && !String(id).startsWith("disp-")) {
          await enqueueMutation({
            mutationType: "UPDATE",
            target: "medicine_dispensing",
            payload: { id, ...updatePayload },
          });
        }
      }
    }
  } catch (snapErr) {
    console.warn("Failed to update snapshot store for follow-up update:", snapErr);
  }

  return { success: true };
};

export const getDispensingHistory = async ({ facilityId, patientId, limit = null } = {}) => {
  const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
  const invMap = new Map(cachedInventory.map((i) => [String(i.id), i]));
  const enrichRow = (r) => {
    if (!r) return r;
    const inv = r.inventory_id
      ? invMap.get(String(r.inventory_id))
      : r.batch?.id
      ? invMap.get(String(r.batch.id))
      : null;
    const resolvedBrand =
      r.batch?.brand_name ||
      r.medicine?.brand_name ||
      r.brand_name ||
      inv?.brand_name ||
      null;

    return {
      ...r,
      brand_name: resolvedBrand,
      batch: r.batch
        ? { ...r.batch, brand_name: resolvedBrand || r.batch.brand_name || null }
        : inv
        ? {
            batch_number: inv.batch_number,
            expiration_date: inv.expiration_date,
            unit_cost: inv.unit_cost,
            brand_name: resolvedBrand,
          }
        : null,
    };
  };

  const isOnline = isCurrentNetworkOnline();
  if (isOnline) {
    try {
      const buildQuery = () => {
        let query = supabase
          .from("medicine_dispensing")
          .select(DISPENSING_SELECT)
          .order("dispense_date", { ascending: false })
          .order("id", { ascending: false });

        if (facilityId) {
          query = query.eq("facility_id", facilityId);
        }

        if (patientId) {
          query = query.eq("patient_id", patientId);
        }

        return query;
      };

      if (Number.isFinite(limit) && limit > 0) {
        const { data, error } = await buildQuery().limit(limit);
        if (!error && data) {
          return data.map(enrichRow);
        }
      } else {
        const data = await fetchAllRows(buildQuery, 1000);
        if (Array.isArray(data)) {
          return data.map(enrichRow);
        }
      }
    } catch (err) {
      console.warn("Online dispensing history fetch failed, falling back to snapshot:", err);
    }
  }

  const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
  let filtered = cachedDispensing;
  if (facilityId) {
    filtered = filtered.filter(
      (d) => String(d.facility_id) === String(facilityId)
    );
  }
  if (patientId) {
    filtered = filtered.filter(
      (d) => String(d.patient_id || d.patient?.id) === String(patientId)
    );
  }
  return filtered.map(enrichRow);
};

export const completeWalkInDispensing = async ({
  dispenseDate = null,
  facilityId,
  items,
  patientId,
  prescribedBy,
}) => {
  const operationId = globalThis.crypto.randomUUID();
  const normalizedDispenseDate = normalizeBacklogDispenseDateIso(dispenseDate);
  const rpcPayload = buildWalkInRpcPayload({
    dispenseDate: normalizedDispenseDate,
    items,
    operationId,
    patientId,
    prescribedBy,
  });

  const { data, error, isOfflineQueued } = await dataClient.rpc("dispense_walk_in_idempotent", rpcPayload);

  if (error) {
    throw error;
  }

  const nowTimestamp = Date.now();
  const nowIso = new Date(nowTimestamp).toISOString();
  const effectiveDispenseIso = normalizedDispenseDate || data?.dispensed_at || nowIso;

  // Optimistically update local inventory snapshot
  try {
    const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    const dispensingFacilityId = data?.facility_id || facilityId;
    const { updatedInventory, allocationsByMedicine } = allocateWalkInInventoryFefo({
      facilityId: dispensingFacilityId,
      inventoryRows: cachedInventory,
      items,
    });
    saveSnapshot(STORAGE_KEYS.INVENTORY, updatedInventory);

    // Also optimistically record dispensing event in snapshot using deterministic UUID transaction_id
    const txId = data?.transaction_id || operationId;
    const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
    const cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
    const medicinesMap = new Map(cachedMedicines.map((m) => [String(m.id), m]));
    const cachedPatients = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    const pat = cachedPatients.find((p) => String(p.id) === String(patientId)) || null;

    const newDispenseRecords = items.flatMap((item) => {
      const med =
        item.medicine ||
        medicinesMap.get(String(item.medicine_id)) ||
        {};
      const generic = (med.generic_name || item.generic_name || "").trim();
      const brand = (med.brand_name || item.brand_name || "").trim();
      const dosage = (med.dosage || item.dosage || "").trim();
      const unit = (med.unit_of_measure || item.unit_of_measure || "").trim();
      const unitCost = Number(med.unit_cost ?? item.unit_cost ?? 0);
      const neededQty = Number(item.needed_quantity ?? item.quantity);
      const requestedQty = Number(item.quantity || 0);
      const allocationEntry =
        allocationsByMedicine.get(item.medicine_id) ||
        allocationsByMedicine.get(String(item.medicine_id)) ||
        {};
      const medAllocations = Array.isArray(allocationEntry.allocations)
        ? allocationEntry.allocations
        : [];

      const baseRecord = {
        dispensing_transaction_id: txId,
        facility_id: dispensingFacilityId,
        patient_id: patientId,
        patient: pat,
        medicine_id: item.medicine_id,
        needed_quantity: neededQty,
        dispense_date: effectiveDispenseIso,
        prescribed_by: prescribedBy,
        follow_up_action: item.follow_up_action || null,
        follow_up_date: item.follow_up_date || null,
        referred_facility_id: item.referred_facility_id || null,
        record_type: "LIVE_DISPENSING",
        generic_name: generic,
        brand_name: brand,
        dosage,
        unit_of_measure: unit,
        unit_cost: unitCost,
        medicine: {
          id: item.medicine_id,
          generic_name: generic,
          brand_name: brand,
          dosage,
          unit_of_measure: unit,
          unit_cost: unitCost,
        },
      };

      const rows = medAllocations.map((alloc, allocIndex) => ({
        ...baseRecord,
        id: `disp-${nowTimestamp}-${item.medicine_id}-${allocIndex}`,
        inventory_id: alloc.inventory_id,
        quantity: alloc.quantity,
        batch: {
          batch_number: alloc.batch_number,
          expiration_date: alloc.expiration_date,
        },
      }));

      const allocatedTotal = medAllocations.reduce((sum, alloc) => sum + Number(alloc.quantity || 0), 0);
      const deficitRemainder = requestedQty - allocatedTotal;
      if (deficitRemainder > 0) {
        rows.push({
          ...baseRecord,
          id: `disp-${nowTimestamp}-${item.medicine_id}-deficit`,
          inventory_id: null,
          quantity: deficitRemainder,
          is_deficit: true,
          batch: null,
        });
      }

      return rows;
    });
    saveSnapshot(STORAGE_KEYS.DISPENSING, [...newDispenseRecords, ...cachedDispensing]);

    if (isTauriEnvironment()) {
      try {
        const db = await getSqliteDb();
        const touchedMedIds = new Set(items.map((it) => String(it.medicine_id)));
        const affectedLots = updatedInventory.filter(
          (row) =>
            String(row.facility_id) === String(dispensingFacilityId) &&
            touchedMedIds.has(String(row.medicine_id))
        );
        for (const lot of affectedLots) {
          await db.execute(
            `UPDATE inventory SET quantity = ?, data_json = ?, updated_at = ? WHERE id = ?`,
            [lot.quantity, JSON.stringify(lot), nowIso, lot.id]
          );
        }
        const isSyncedFlag = isOfflineQueued ? 0 : 1;
        for (const rec of newDispenseRecords) {
          await db.execute(
            `INSERT OR REPLACE INTO dispensing_records (
              id, dispensing_transaction_id, facility_id, patient_id, medicine_id,
              quantity, dispensed_by, data_json, created_at, updated_at, is_synced
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              rec.id,
              rec.dispensing_transaction_id,
              rec.facility_id,
              rec.patient_id,
              rec.medicine_id,
              rec.quantity,
              rec.prescribed_by || null,
              JSON.stringify(rec),
              rec.dispense_date || nowIso,
              nowIso,
              isSyncedFlag,
            ]
          );
        }
      } catch (sqliteErr) {
        console.warn("Failed to update local SQLite records after walk-in dispensing:", sqliteErr);
      }
    }
  } catch (optErr) {
    console.warn("Optimistic local inventory update failed:", optErr);
  }

  if (isOfflineQueued) {
    return {
      dispensed_at: effectiveDispenseIso,
      transaction_id: operationId,
      queued: true,
    };
  }

  return data;
};

export const voidDispensingTransaction = async ({ reason, transactionId }) => {
  const { error } = await dataClient.rpc("void_dispensing_transaction", {
    p_reason: reason,
    p_transaction_id: transactionId,
  });

  if (error) {
    throw error;
  }

  // Optimistically update local snapshots for offline and immediate consistency
  try {
    const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
    const matchingRows = cachedDispensing.filter(
      (d) =>
        String(d.dispensing_transaction_id) === String(transactionId) ||
        String(d.id) === String(transactionId)
    );

    if (matchingRows.length > 0) {
      const nowIso = new Date().toISOString();
      const unvoidedMatchingRows = matchingRows.filter((d) => !d.voided_at);
      const updatedDispensing = cachedDispensing.map((d) => {
        if (
          String(d.dispensing_transaction_id) === String(transactionId) ||
          String(d.id) === String(transactionId)
        ) {
          return {
            ...d,
            voided_at: nowIso,
            void_reason: reason,
          };
        }
        return d;
      });
      saveSnapshot(STORAGE_KEYS.DISPENSING, updatedDispensing);

      // Restore returned stock quantities to local inventory snapshot & SQLite,
      // subtracting any unrecovered stock_deficit_audits quantity (matching PostgreSQL void_dispensing_transaction).
      const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
      if (cachedInventory.length > 0 && unvoidedMatchingRows.length > 0) {
        const cachedDeficitAudits = getSnapshot(STORAGE_KEYS.DEFICIT_AUDITS, []);
        const deficitByRecordId = new Map();
        const deficitByTxAndBatch = new Map();
        for (const audit of Array.isArray(cachedDeficitAudits) ? cachedDeficitAudits : []) {
          if (!audit || audit.reconciliation_action === "DEDUCTED_FROM_RESTOCK") continue;
          const defQty = Math.max(0, Number(audit.deficit_quantity || 0));
          if (defQty <= 0) continue;
          if (audit.dispensing_id) {
            const k = String(audit.dispensing_id);
            deficitByRecordId.set(k, (deficitByRecordId.get(k) || 0) + defQty);
          }
          if (audit.dispensing_transaction_id && audit.inventory_batch_id) {
            const tk = `${audit.dispensing_transaction_id}:${audit.inventory_batch_id}`;
            deficitByTxAndBatch.set(tk, (deficitByTxAndBatch.get(tk) || 0) + defQty);
          }
        }

        const restoreByInventoryId = new Map();

        for (const vr of unvoidedMatchingRows) {
          const rawQty = Number(vr.quantity || 0);
          if (vr.is_deficit || rawQty <= 0) {
            continue;
          }
          const matchedLotId =
            vr.inventory_id ||
            (vr.batch?.batch_number
              ? cachedInventory.find(
                  (inv) =>
                    String(vr.facility_id) === String(inv.facility_id) &&
                    String(vr.medicine_id) === String(inv.medicine_id) &&
                    String(inv.batch_number || "") === String(vr.batch.batch_number)
                )?.id
              : null);
          const unrecoveredDeficit =
            (vr.id ? deficitByRecordId.get(String(vr.id)) : 0) ||
            (vr.dispensing_transaction_id && matchedLotId
              ? deficitByTxAndBatch.get(`${vr.dispensing_transaction_id}:${matchedLotId}`)
              : 0) ||
            0;
          const restoreQty = Math.max(0, rawQty - unrecoveredDeficit);
          if (restoreQty <= 0 || !matchedLotId) {
            continue;
          }
          const key = String(matchedLotId);
          restoreByInventoryId.set(key, (restoreByInventoryId.get(key) || 0) + restoreQty);
        }

        if (restoreByInventoryId.size > 0) {
          const restoredLots = [];
          const updatedInventory = cachedInventory.map((inv) => {
            const restoreQty = restoreByInventoryId.get(String(inv.id)) || 0;
            if (restoreQty <= 0) {
              return inv;
            }
            const nextLot = {
              ...inv,
              quantity: Number(inv.quantity || 0) + restoreQty,
            };
            restoredLots.push(nextLot);
            return nextLot;
          });
          saveSnapshot(STORAGE_KEYS.INVENTORY, updatedInventory);

          if (isTauriEnvironment() && restoredLots.length > 0) {
            try {
              const db = await getSqliteDb();
              for (const lot of restoredLots) {
                await db.execute(
                  `UPDATE inventory SET quantity = ?, data_json = ?, updated_at = ? WHERE id = ?`,
                  [lot.quantity, JSON.stringify(lot), nowIso, lot.id]
                );
              }
            } catch (sqliteErr) {
              console.warn("Failed to update local SQLite inventory after void:", sqliteErr);
            }
          }
        }
      }
    }
  } catch (snapErr) {
    console.warn("Optimistic snapshot update failed after void:", snapErr);
  }
};

