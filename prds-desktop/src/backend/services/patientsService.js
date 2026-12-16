import { supabase } from "../client/supabase";
import { saveSnapshot, getSnapshot, getCachedUserSession, STORAGE_KEYS } from "../database/snapshotStore";
import { getSqliteDb, isTauriEnvironment } from "../database/sqliteClient";
import { isCurrentNetworkOnline } from "../sync/networkStatus";
import { isConnectivityError } from "../client/networkErrorUtils";
import { createOfflineInsertPayload, enqueueMutation } from "../sync/outboxQueue";
import { deductWalkInInventoryFefo } from "../../shared/utils/dispensingUtils";

export async function persistPatientToSqlite(patient) {
  if (!isTauriEnvironment() || !patient?.id) return;
  try {
    const db = await getSqliteDb();
    // Columns must match the SQLite `patients` schema (sqliteClient.js); all extended
    // fields (middle_name, address, registered_by, ...) live inside data_json.
    await db.execute(
      `INSERT OR REPLACE INTO patients (
        id, facility_id, first_name, last_name, philhealth_id, patient_code,
        date_of_birth, gender, patient_category, patient_category_other,
        status, data_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        patient.id,
        patient.facility_id || null,
        patient.first_name || "",
        patient.last_name || "",
        patient.philhealth_id || null,
        patient.patient_code || "",
        patient.date_of_birth || null,
        patient.gender || null,
        patient.patient_category || null,
        patient.patient_category_other || null,
        patient.status || "ACTIVE",
        JSON.stringify(patient),
        patient.updated_at || new Date().toISOString(),
      ]
    );
  } catch (err) {
    console.warn("Failed to persist patient to SQLite:", err);
  }
}
export function dispatchPatientsChanged(detail = null) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent("prds:patients-changed", { detail }));
    } catch {
      // ignore
    }
  }
}

export const hydratePatientRegisteredBy = (patientsList = []) => {
  const users = getSnapshot(STORAGE_KEYS.USERS, []);
  const { profile: sessionProfile } = getCachedUserSession();
  const userMap = new Map();

  if (Array.isArray(users)) {
    users.forEach((u) => {
      if (u?.id) {
        userMap.set(u.id, u);
      }
    });
  }
  if (sessionProfile?.id) {
    userMap.set(sessionProfile.id, sessionProfile);
  }

  return (patientsList || []).map((patient) => {
    if (!patient) return patient;
    if (patient.registered_by && (patient.registered_by.first_name || typeof patient.registered_by === "string")) {
      return patient;
    }
    if (patient.created_by && userMap.has(patient.created_by)) {
      const author = userMap.get(patient.created_by);
      return {
        ...patient,
        registered_by: {
          id: author.id,
          first_name: author.first_name,
          last_name: author.last_name,
          role: author.role,
        },
      };
    }
    return patient;
  });
};

const PATIENT_SELECT = `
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
  facility_id,
  created_by,
  created_at,
  updated_at,
  archived_at,
  archived_by,
  archive_reason,
  facility:facilities!patients_facility_id_fkey(
    id,
    facility_name,
    facility_code,
    facility_type,
    address
  ),
  registered_by:profiles!patients_created_by_fkey(
    id,
    first_name,
    last_name,
    role
  )
`;

export const getPatients = async ({ archiveMode = "active", facilityId } = {}) => {
  if (!isCurrentNetworkOnline()) {
    const cached = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    const filtered = facilityId ? cached.filter((p) => p.facility_id === facilityId) : cached;
    return hydratePatientRegisteredBy(filtered);
  }

  try {
    let query = supabase.from("patients").select(PATIENT_SELECT);

    if (facilityId) {
      query = query.eq("facility_id", facilityId);
    }

    if (archiveMode === "archived") {
      query = query.not("archived_at", "is", null);
    } else if (archiveMode !== "all") {
      query = query.is("archived_at", null);
    }

    const { data, error } = await query.order("created_at", { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    const hydrated = hydratePatientRegisteredBy(data || []);

    if (hydrated && (!facilityId || facilityId.length === 0)) {
      saveSnapshot(STORAGE_KEYS.PATIENTS, hydrated);
    }

    return hydrated;
  } catch (err) {
    console.warn("getPatients online error, using snapshot:", err);
    const cached = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    const filtered = facilityId ? cached.filter((p) => p.facility_id === facilityId) : cached;
    return hydratePatientRegisteredBy(filtered);
  }
};

export const getHealthCenterFacilities = async () => {
  if (!isCurrentNetworkOnline()) {
    const cached = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    return cached.filter((f) => f.facility_type === "HEALTH_CENTER" && f.status === "ACTIVE");
  }

  try {
    const { data, error } = await supabase
      .from("facilities")
      .select("id, facility_name, facility_code, facility_type, address, status")
      .eq("facility_type", "HEALTH_CENTER")
      .eq("status", "ACTIVE")
      .order("facility_name", { ascending: true });

    if (error) {
      throw new Error(error.message);
    }

    return data || [];
  } catch {
    const cached = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    return cached.filter((f) => f.facility_type === "HEALTH_CENTER" && f.status === "ACTIVE");
  }
};

export const createPatient = async (payload) => {
  const isOnline = isCurrentNetworkOnline();
  const { user: sessionUser, profile: sessionProfile } = getCachedUserSession();
  const creatorId = payload.created_by || sessionProfile?.id || sessionUser?.id || null;

  const insertPayload = {
    ...payload,
    patient_category: payload.patient_category || "REGULAR",
    patient_category_other:
      payload.patient_category === "OTHER"
        ? (payload.patient_category_other && String(payload.patient_category_other).trim()) || null
        : null,
    ...(creatorId ? { created_by: creatorId } : {}),
  };

  const users = getSnapshot(STORAGE_KEYS.USERS, []);
  const creatorProfile =
    (sessionProfile && sessionProfile.id === creatorId ? sessionProfile : null) ||
    (Array.isArray(users) ? users.find((u) => u?.id === creatorId) : null) ||
    null;

  const registeredByObj = creatorProfile
    ? {
        id: creatorProfile.id,
        first_name: creatorProfile.first_name,
        last_name: creatorProfile.last_name,
        role: creatorProfile.role,
      }
    : null;

  if (!isOnline) {
    const offlinePayload = createOfflineInsertPayload(insertPayload);
    const facilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    const patientFacility = facilities.find((f) => f.id === offlinePayload.facility_id);
    const newRecord = {
      ...offlinePayload,
      facility: patientFacility || null,
      registered_by: registeredByObj,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    await enqueueMutation({
      mutationType: "INSERT",
      target: "patients",
      payload: offlinePayload,
    });
    const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    saveSnapshot(STORAGE_KEYS.PATIENTS, [newRecord, ...current]);
    await persistPatientToSqlite(newRecord);
    dispatchPatientsChanged({ action: "create", patient: newRecord });
    return newRecord;
  }

  try {
    const { data, error } = await supabase
      .from("patients")
      .insert(insertPayload)
      .select(PATIENT_SELECT)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    if (data) {
      if (!data.registered_by && registeredByObj) {
        data.registered_by = registeredByObj;
      }
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      saveSnapshot(STORAGE_KEYS.PATIENTS, [data, ...current]);
      await persistPatientToSqlite(data);
    }
    dispatchPatientsChanged({ action: "create", patient: data });

    return data;
  } catch (err) {
    const isNetworkErr =
      !isCurrentNetworkOnline() ||
      err.message?.includes("Failed to fetch") ||
      err.message?.includes("NetworkError");

    if (isNetworkErr) {
      const offlinePayload = createOfflineInsertPayload(insertPayload);
      const facilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
      const patientFacility = facilities.find((f) => f.id === offlinePayload.facility_id);
      const newRecord = {
        ...offlinePayload,
        facility: patientFacility || null,
        registered_by: registeredByObj,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      await enqueueMutation({
        mutationType: "INSERT",
        target: "patients",
        payload: offlinePayload,
      });
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      saveSnapshot(STORAGE_KEYS.PATIENTS, [newRecord, ...current]);
      await persistPatientToSqlite(newRecord);
      dispatchPatientsChanged({ action: "create", patient: newRecord });
      return newRecord;
    }
    throw err;
  }
};

export const updatePatient = async (patientId, payload) => {
  const isOnline = isCurrentNetworkOnline();

  const sanitizedPayload = {
    ...payload,
    ...(payload.patient_category !== undefined
      ? {
          patient_category: payload.patient_category || "REGULAR",
          patient_category_other:
            payload.patient_category === "OTHER"
              ? (payload.patient_category_other && String(payload.patient_category_other).trim()) || null
              : null,
        }
      : {}),
  };

  if (!isOnline) {
    const updateValues = { ...sanitizedPayload, updated_at: new Date().toISOString() };
    await enqueueMutation({
      mutationType: "UPDATE",
      target: "patients",
      payload: { id: patientId, values: updateValues },
    });
    const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    let updatedRecord = null;
    const updatedList = current.map((p) => {
      if (p.id === patientId) {
        updatedRecord = { ...p, ...updateValues };
        return updatedRecord;
      }
      return p;
    });
    saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
    const finalRecord = updatedRecord || { id: patientId, ...updateValues };
    await persistPatientToSqlite(finalRecord);
    dispatchPatientsChanged({ action: "update", patient: finalRecord });
    return finalRecord;
  }

  try {
    const { data, error } = await supabase
      .from("patients")
      .update({ ...sanitizedPayload, updated_at: new Date().toISOString() })
      .eq("id", patientId)
      .select(PATIENT_SELECT)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    if (data) {
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      const updatedList = current.map((p) => (p.id === patientId ? data : p));
      saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
      await persistPatientToSqlite(data);
    }
    dispatchPatientsChanged({ action: "update", patient: data });

    return data;
  } catch (err) {
    const isNetworkErr =
      !isCurrentNetworkOnline() ||
      isConnectivityError(err);

    if (isNetworkErr) {
      const updateValues = { ...sanitizedPayload, updated_at: new Date().toISOString() };
      await enqueueMutation({
        mutationType: "UPDATE",
        target: "patients",
        payload: { id: patientId, values: updateValues },
      });
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      let updatedRecord = null;
      const updatedList = current.map((p) => {
        if (p.id === patientId) {
          updatedRecord = { ...p, ...updateValues };
          return updatedRecord;
        }
        return p;
      });
      saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
      const finalRecord = updatedRecord || { id: patientId, ...updateValues };
      await persistPatientToSqlite(finalRecord);
      dispatchPatientsChanged({ action: "update", patient: finalRecord });
      return finalRecord;
    }
    throw err;
  }
};

export const archivePatient = async (patientId, { reason = "" } = {}) => {
  const { user: sessionUser, profile: sessionProfile } = getCachedUserSession();
  const archiverId = sessionProfile?.id || sessionUser?.id || null;

  const archivePayload = {
    archive_reason: reason?.trim() || null,
    archived_at: new Date().toISOString(),
    archived_by: archiverId,
    updated_at: new Date().toISOString(),
  };

  const isOnline = isCurrentNetworkOnline();

  if (!isOnline) {
    await enqueueMutation({
      mutationType: "UPDATE",
      target: "patients",
      payload: { id: patientId, values: archivePayload },
    });
    const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    let updatedRecord = null;
    const updatedList = current.map((p) => {
      if (p.id === patientId) {
        updatedRecord = { ...p, ...archivePayload };
        return updatedRecord;
      }
      return p;
    });
    saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
    const finalRecord = updatedRecord || { id: patientId, ...archivePayload };
    await persistPatientToSqlite(finalRecord);
    dispatchPatientsChanged({ action: "archive", patientId });
    return finalRecord;
  }

  try {
    const { data, error } = await supabase
      .from("patients")
      .update(archivePayload)
      .eq("id", patientId)
      .select(PATIENT_SELECT)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    if (data) {
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      const updatedList = current.map((p) => (p.id === patientId ? data : p));
      saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
      await persistPatientToSqlite(data);
    }
    dispatchPatientsChanged({ action: "archive", patientId });

    return data;
  } catch (err) {
    const isNetworkErr =
      !isCurrentNetworkOnline() ||
      err.message?.includes("Failed to fetch") ||
      err.message?.includes("NetworkError");

    if (isNetworkErr) {
      await enqueueMutation({
        mutationType: "UPDATE",
        target: "patients",
        payload: { id: patientId, values: archivePayload },
      });
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      let updatedRecord = null;
      const updatedList = current.map((p) => {
        if (p.id === patientId) {
          updatedRecord = { ...p, ...archivePayload };
          return updatedRecord;
        }
        return p;
      });
      saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
      const finalRecord = updatedRecord || { id: patientId, ...archivePayload };
      await persistPatientToSqlite(finalRecord);
      dispatchPatientsChanged({ action: "archive", patientId });
      return finalRecord;
    }
    throw err;
  }
};

export const restorePatient = async (patientId) => {
  const restorePayload = {
    archive_reason: null,
    archived_at: null,
    archived_by: null,
    updated_at: new Date().toISOString(),
  };

  const isOnline = isCurrentNetworkOnline();

  if (!isOnline) {
    await enqueueMutation({
      mutationType: "UPDATE",
      target: "patients",
      payload: { id: patientId, values: restorePayload },
    });
    const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    let updatedRecord = null;
    const updatedList = current.map((p) => {
      if (p.id === patientId) {
        updatedRecord = { ...p, ...restorePayload };
        return updatedRecord;
      }
      return p;
    });
    saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
    const finalRecord = updatedRecord || { id: patientId, ...restorePayload };
    await persistPatientToSqlite(finalRecord);
    dispatchPatientsChanged({ action: "restore", patientId });
    return finalRecord;
  }

  try {
    const { data, error } = await supabase
      .from("patients")
      .update(restorePayload)
      .eq("id", patientId)
      .select(PATIENT_SELECT)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    if (data) {
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      const updatedList = current.map((p) => (p.id === patientId ? data : p));
      saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
      await persistPatientToSqlite(data);
    }
    dispatchPatientsChanged({ action: "restore", patientId });

    return data;
  } catch (err) {
    const isNetworkErr =
      !isCurrentNetworkOnline() ||
      err.message?.includes("Failed to fetch") ||
      err.message?.includes("NetworkError");

    if (isNetworkErr) {
      await enqueueMutation({
        mutationType: "UPDATE",
        target: "patients",
        payload: { id: patientId, values: restorePayload },
      });
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      let updatedRecord = null;
      const updatedList = current.map((p) => {
        if (p.id === patientId) {
          updatedRecord = { ...p, ...restorePayload };
          return updatedRecord;
        }
        return p;
      });
      saveSnapshot(STORAGE_KEYS.PATIENTS, updatedList);
      const finalRecord = updatedRecord || { id: patientId, ...restorePayload };
      await persistPatientToSqlite(finalRecord);
      dispatchPatientsChanged({ action: "restore", patientId });
      return finalRecord;
    }
    throw err;
  }
};

export const getPatientReferenceCounts = async (patientId) => {
  const countLocalDispensingForPatient = () => {
    const cached = getSnapshot(STORAGE_KEYS.DISPENSING, []);
    return (Array.isArray(cached) ? cached : []).filter(
      (d) => String(d?.patient_id || d?.patient?.id) === String(patientId)
    ).length;
  };

  if (!isCurrentNetworkOnline()) {
    return { dispensing: countLocalDispensingForPatient() };
  }

  try {
    const dispensingResult = await supabase
      .from("medicine_dispensing")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", patientId);

    if (dispensingResult.error) {
      return { dispensing: countLocalDispensingForPatient() };
    }

    return {
      dispensing: Math.max(dispensingResult.count || 0, countLocalDispensingForPatient()),
    };
  } catch {
    return { dispensing: countLocalDispensingForPatient() };
  }
};

export const deleteArchivedPatient = async (patientId) => {
  const referenceCounts = await getPatientReferenceCounts(patientId);
  const hasHistory = referenceCounts.dispensing > 0;

  if (hasHistory) {
    throw new Error(
      "This patient has dispensing history and cannot be permanently deleted. Keep the archived record for audit history."
    );
  }

  const isOnline = isCurrentNetworkOnline();
  if (!isOnline) {
    await enqueueMutation({
      mutationType: "DELETE",
      target: "patients",
      payload: { id: patientId },
    });
    const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    saveSnapshot(
      STORAGE_KEYS.PATIENTS,
      current.filter((p) => p.id !== patientId)
    );
    return;
  }

  try {
    const { error } = await supabase.from("patients").delete().eq("id", patientId);

    if (error) {
      throw new Error(error.message);
    }

    const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
    saveSnapshot(
      STORAGE_KEYS.PATIENTS,
      current.filter((p) => p.id !== patientId)
    );
  } catch (err) {
    const isNetworkErr =
      !isCurrentNetworkOnline() ||
      err.message?.includes("Failed to fetch") ||
      err.message?.includes("NetworkError");

    if (isNetworkErr) {
      await enqueueMutation({
        mutationType: "DELETE",
        target: "patients",
        payload: { id: patientId },
      });
      const current = getSnapshot(STORAGE_KEYS.PATIENTS, []);
      saveSnapshot(
        STORAGE_KEYS.PATIENTS,
        current.filter((p) => p.id !== patientId)
      );
      return;
    }
    throw err;
  }
};

export const getManualRecordMedicines = async () => {
  if (!isCurrentNetworkOnline()) {
    return getSnapshot(STORAGE_KEYS.MEDICINES, []);
  }

  try {
    const { data, error } = await supabase
      .from("medicines")
      .select("id, generic_name, dosage, unit_of_measure")
      .order("generic_name", { ascending: true });

    if (error) {
      return getSnapshot(STORAGE_KEYS.MEDICINES, []);
    }

    if (data) {
      saveSnapshot(STORAGE_KEYS.MEDICINES, data);
    }

    return data || [];
  } catch {
    return getSnapshot(STORAGE_KEYS.MEDICINES, []);
  }
};

export const getActiveFacilities = async () => {
  if (!isCurrentNetworkOnline()) {
    const cached = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    return cached.filter((f) => f.status === "ACTIVE");
  }

  try {
    const { data, error } = await supabase
      .from("facilities")
      .select("id, facility_name, facility_code, facility_type, address, status")
      .eq("status", "ACTIVE")
      .order("facility_name", { ascending: true });

    if (error) {
      const cached = getSnapshot(STORAGE_KEYS.FACILITIES, []);
      return cached.filter((f) => f.status === "ACTIVE");
    }

    return data || [];
  } catch {
    const cached = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    return cached.filter((f) => f.status === "ACTIVE");
  }
};

async function applyLocalManualDispensingDeduction({
  facilityId,
  medicineId,
  releasedQuantity,
}) {
  const qty = Number(releasedQuantity || 0);
  if (!facilityId || !medicineId || qty <= 0) return;

  try {
    const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    if (!cachedInventory.length) return;

    const prevQtyById = new Map(
      cachedInventory.map((row) => [String(row.id), Number(row.quantity || 0)])
    );
    const updatedInventory = deductWalkInInventoryFefo({
      facilityId,
      inventoryRows: cachedInventory,
      items: [{ medicine_id: medicineId, quantity: qty }],
    });
    saveSnapshot(STORAGE_KEYS.INVENTORY, updatedInventory);

    if (isTauriEnvironment()) {
      const db = await getSqliteDb();
      const nowIso = new Date().toISOString();
      const changedLots = updatedInventory.filter(
        (row) => prevQtyById.get(String(row.id)) !== Number(row.quantity || 0)
      );
      for (const lot of changedLots) {
        await db.execute(
          `UPDATE inventory SET quantity = ?, data_json = ?, updated_at = ? WHERE id = ?`,
          [lot.quantity, JSON.stringify(lot), nowIso, lot.id]
        );
      }
    }
  } catch (err) {
    console.warn("Failed to deduct local inventory after manual dispensing:", err);
  }
}

export const addPatientManualDispensingRecord = async ({
  date,
  dispensedBy,
  facilityId,
  medicineId,
  neededQuantity,
  patientId,
  prescribedBy,
  recordType = "HISTORY_ONLY",
  releasedQuantity,
}) => {
  const operationId = globalThis.crypto.randomUUID();
  const args = {
    p_operation_id: operationId,
    p_dispense_date: date,
    p_dispensing_facility_id: facilityId,
    p_manual_dispensed_by: dispensedBy,
    p_medicine_id: medicineId,
    p_needed_quantity: Number(neededQuantity),
    p_patient_id: patientId,
    p_prescribed_by: prescribedBy,
    p_quantity: Number(releasedQuantity),
    p_record_type: recordType,
  };

  const applyDeductionIfLiveRecord = async () => {
    if (recordType === "BARANGAY_DISPENSING_LOG") {
      await applyLocalManualDispensingDeduction({
        facilityId,
        medicineId,
        releasedQuantity,
      });
    }
  };

  const appendLocalManualDispensingRecord = (recordId = operationId) => {
    const existing = getSnapshot(STORAGE_KEYS.DISPENSING, []);
    const medicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
    const medicineObj =
      (Array.isArray(medicines) ? medicines : []).find((m) => String(m?.id) === String(medicineId)) || null;
    const localRecord = {
      id: recordId,
      dispensing_transaction_id: operationId,
      patient_id: patientId,
      facility_id: facilityId,
      medicine_id: medicineId,
      medicine: medicineObj,
      quantity: Number(releasedQuantity),
      needed_quantity: Number(neededQuantity),
      prescribed_by: prescribedBy,
      manual_dispensed_by: dispensedBy,
      dispense_date: date,
      record_type: recordType,
      is_manual_record: true,
      created_at: new Date().toISOString(),
    };
    const next = [
      localRecord,
      ...(Array.isArray(existing) ? existing : []).filter((r) => String(r?.id) !== String(recordId)),
    ];
    saveSnapshot(STORAGE_KEYS.DISPENSING, next);
  };

  const isOnline = isCurrentNetworkOnline();
  if (!isOnline) {
    await enqueueMutation({
      mutationType: "RPC",
      target: "add_patient_manual_dispensing_record_idempotent",
      payload: args,
    });
    await applyDeductionIfLiveRecord();
    appendLocalManualDispensingRecord(`disp-manual-${operationId}`);
    return { success: true, offline: true, operation_id: operationId };
  }

  try {
    const { data, error } = await supabase.rpc(
      "add_patient_manual_dispensing_record_idempotent",
      args
    );

    if (error) {
      throw new Error(error.message);
    }

    await applyDeductionIfLiveRecord();
    appendLocalManualDispensingRecord(data?.id || operationId);
    return data;
  } catch (err) {
    const isNetworkErr =
      !isCurrentNetworkOnline() ||
      isConnectivityError(err);

    if (isNetworkErr) {
      await enqueueMutation({
        mutationType: "RPC",
        target: "add_patient_manual_dispensing_record_idempotent",
        payload: args,
      });
      await applyDeductionIfLiveRecord();
      appendLocalManualDispensingRecord(`disp-manual-${operationId}`);
      return { success: true, offline: true, operation_id: operationId };
    }
    throw err;
  }
};
