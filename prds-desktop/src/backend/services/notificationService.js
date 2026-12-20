import { supabase } from "../client/supabase";
import { getSnapshot, saveSnapshot, getCachedUserSession, STORAGE_KEYS } from "../database/snapshotStore";
import { isCurrentNetworkOnline } from "../sync/networkStatus";
import { enqueueMutation } from "../sync/outboxQueue";
import { isConnectivityError } from "../client/networkErrorUtils";
import { normalizeNotificationReadArgs, parseStockAlertNotification } from "@shared/utils/notificationUtils";
import { getLocalTodayIso } from "@shared/utils/dispensingUtils";
import { isChoFacility } from "@shared/utils/facilityUtils";
import {
  getExpiryStatus,
  getMedicineName,
  getStockStatus,
  isDisposedLot,
  isReturnedLot,
} from "@shared/utils/inventoryUtils";
import { ensureScheduledProgramNotifications } from "./otherProgramsService";

const ROLE_LABELS = {
  PHARMA_II: "Pharmacist II",
  PHARMA_I: "Pharmacist I",
  BHW: "Barangay Health Worker",
};

const createUuid = () =>
  typeof globalThis !== "undefined" && globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : null;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emittedAlertKeysThisSession = new Set();

const toLocalDateKey = (value) => {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value).slice(0, 10);
  }
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const tryPersistOwnNotification = async (notification, profile = null) => {
  if (
    !notification?.id ||
    !notification?.user_id ||
    profile?.role !== "PHARMA_II" ||
    !isCurrentNetworkOnline() ||
    !supabase ||
    !UUID_REGEX.test(String(notification.id))
  ) {
    return;
  }

  try {
    const { error } = await supabase.from("notifications").insert({
      id: notification.id,
      user_id: notification.user_id,
      title: notification.title,
      message: notification.message,
      is_read: false,
    });
    if (error && error.code !== "23505") {
      console.warn("Could not persist generated notification to remote:", error);
    }
  } catch (err) {
    console.warn("Error inserting generated notification to remote:", err);
  }
};

export async function ensurePendingApprovalAndRequestNotifications({
  profile = null,
  existingNotifications = [],
  facilities = [],
  pendingUsers = null,
  pendingRequests = null,
} = {}) {
  let activeProfile = profile;
  if (!activeProfile) {
    try {
      activeProfile = getCachedUserSession()?.profile || null;
    } catch {
      activeProfile = null;
    }
  }

  if (!activeProfile?.id || (activeProfile.role !== "PHARMA_II" && activeProfile.role !== "PHARMA_I")) {
    return { addedNotifications: [], mergedNotifications: existingNotifications };
  }

  const facilityMap = new Map(
    (Array.isArray(facilities) && facilities.length > 0
      ? facilities
      : getSnapshot(STORAGE_KEYS.FACILITIES, [])
    ).map((f) => [String(f.id), f])
  );

  const addedNotifications = [];
  const baseList = Array.isArray(existingNotifications) ? existingNotifications : [];
  const checkList = [...baseList];

  // 1. Pharmacist II: notify for PENDING newly registered user accounts awaiting credential review
  if (activeProfile.role === "PHARMA_II") {
    const userSource = Array.isArray(pendingUsers)
      ? pendingUsers
      : getSnapshot(STORAGE_KEYS.USERS, []).filter(
          (u) => u && u.status === "PENDING" && u.facility_id && u.id !== activeProfile.id
        );

    for (const u of userSource) {
      if (!u?.id || u.id === activeProfile.id || u.status !== "PENDING" || !u.facility_id) {
        continue;
      }

      const fullName = `${u.first_name || ""} ${u.last_name || ""}`.trim() || "A new user";
      const contactLabel = u.email || u.phone_number || "No contact";
      const roleLabel = ROLE_LABELS[u.role] || u.role || "Staff";
      const facilityObj = u.facility || facilityMap.get(String(u.facility_id)) || null;
      const facilityName = facilityObj?.facility_name || "assigned facility";
      const metaKey = `pending-user-${u.id}`;

      const alreadyNotified = checkList.some((n) => {
        if (!n || n.user_id !== activeProfile.id) return false;
        if (String(n.meta_key || "") === metaKey) return true;
        if (n.title !== "Account Registration Pending Approval") return false;
        const msgLower = String(n.message || "").toLowerCase();
        return (
          (u.email && msgLower.includes(String(u.email).toLowerCase())) ||
          (u.phone_number && msgLower.includes(String(u.phone_number).toLowerCase())) ||
          msgLower.includes(fullName.toLowerCase())
        );
      });

      if (!alreadyNotified) {
        const notifId = createUuid() || metaKey;
        const notif = {
          id: notifId,
          user_id: activeProfile.id,
          title: "Account Registration Pending Approval",
          message: `${fullName} (${contactLabel}) registered as ${roleLabel} for ${facilityName} and is awaiting credential review and account approval.`,
          is_read: false,
          created_at: u.created_at || new Date().toISOString(),
          recipient_first_name: activeProfile.first_name || "City Health Office",
          recipient_last_name: activeProfile.last_name || "(CHO)",
          recipient_role: activeProfile.role,
          recipient_facility_id: activeProfile.facility_id || null,
          facility_name: activeProfile.facility_name || "City Health Office - City of Naga",
          facility_code: activeProfile.facility_code || "CHO-NAGA",
          category: "system",
          target_user_id: u.id,
          meta_key: metaKey,
        };
        addedNotifications.push(notif);
        checkList.unshift(notif);
        void tryPersistOwnNotification(notif, activeProfile);
      }
    }
  }

  // 2. Pharmacist I & Pharmacist II: notify for PENDING BHW medicine requests awaiting review
  const requestSource = Array.isArray(pendingRequests)
    ? pendingRequests
    : getSnapshot(STORAGE_KEYS.REQUESTS, []).filter((r) => r && r.status === "PENDING");

  const usersSnapshot = getSnapshot(STORAGE_KEYS.USERS, []);
  const userMap = new Map(usersSnapshot.map((u) => [String(u.id), u]));

  for (const req of requestSource) {
    if (!req?.id || req.status !== "PENDING") continue;
    // Skip manual paper requisitions entered by CHO staff themselves
    if (String(req.request_source || "SYSTEM").toUpperCase() === "MANUAL_PAPER") continue;

    const reqCode = String(req.id).slice(0, 8).toUpperCase();
    const metaKey = `pending-request-${req.id}`;
    const alreadyNotified = checkList.some((n) => {
      if (!n || n.user_id !== activeProfile.id) return false;
      if (String(n.meta_key || "") === metaKey) return true;
      const msgLower = String(n.message || "").toLowerCase();
      return (
        (n.title === "New Medicine Request" || n.title === "Medicine Request Submitted") &&
        (msgLower.includes(reqCode.toLowerCase()) || msgLower.includes(String(req.id).toLowerCase()))
      );
    });

    if (!alreadyNotified) {
      const facilityObj = req.facility || facilityMap.get(String(req.facility_id)) || null;
      const facilityName = facilityObj?.facility_name || req.facility_name || "Barangay Health Center";
      const requesterObj = req.requester || (req.requested_by ? userMap.get(String(req.requested_by)) : null) || null;
      const requesterName =
        requesterObj
          ? `${requesterObj.first_name || ""} ${requesterObj.last_name || ""}`.trim()
          : "";
      const itemCount = Array.isArray(req.items) ? req.items.length : 0;
      const itemLabel =
        itemCount > 0 ? ` (${itemCount} ${itemCount === 1 ? "item" : "items"})` : "";

      const notifId = createUuid() || metaKey;
      const notif = {
        id: notifId,
        user_id: activeProfile.id,
        title: "New Medicine Request",
        message: `Barangay medicine request #RQ-${reqCode} from ${facilityName}${itemLabel} was submitted by ${requesterName || "Barangay Health Worker"} and is awaiting CHO review.`,
        is_read: false,
        created_at: req.created_at || req.request_date || new Date().toISOString(),
        recipient_first_name: activeProfile.first_name || "City Health Office",
        recipient_last_name: activeProfile.last_name || "(CHO)",
        recipient_role: activeProfile.role,
        recipient_facility_id: activeProfile.facility_id || null,
        facility_name: activeProfile.facility_name || "City Health Office - City of Naga",
        facility_code: activeProfile.facility_code || "CHO-NAGA",
        category: "requests",
        request_id: req.id,
        meta_key: metaKey,
      };
      addedNotifications.push(notif);
      checkList.unshift(notif);
      void tryPersistOwnNotification(notif, activeProfile);
    }
  }

  if (addedNotifications.length > 0) {
    saveSnapshot(STORAGE_KEYS.NOTIFICATIONS, checkList);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("prds:notifications-changed"));
    }
  }

  return {
    addedNotifications,
    mergedNotifications: checkList,
  };
}

export async function ensureLowStockAndExpiryNotifications({
  profile = null,
  existingNotifications = [],
  facilities = [],
  inventoryRows = null,
  medicines = null,
  thresholds = null,
  todayKey = getLocalTodayIso(),
} = {}) {
  let activeProfile = profile;
  if (!activeProfile) {
    try {
      activeProfile = getCachedUserSession()?.profile || null;
    } catch {
      activeProfile = null;
    }
  }

  if (!activeProfile?.id) {
    return { addedNotifications: [], mergedNotifications: existingNotifications };
  }

  const facilityList =
    Array.isArray(facilities) && facilities.length > 0
      ? facilities
      : getSnapshot(STORAGE_KEYS.FACILITIES, []);
  const facilityMap = new Map(facilityList.map((f) => [String(f.id), f]));
  const choFacility = facilityList.find((f) => isChoFacility(f)) || null;
  const isChoRole = activeProfile.role === "PHARMA_I" || activeProfile.role === "PHARMA_II";
  const isBhwRole = activeProfile.role === "BHW";
  const ownFacilityId = String(
    activeProfile.facility_id || (!isBhwRole ? choFacility?.id || "" : "")
  ).trim();

  if (isBhwRole && !ownFacilityId) {
    return { addedNotifications: [], mergedNotifications: existingNotifications };
  }

  const invSource = Array.isArray(inventoryRows)
    ? inventoryRows
    : getSnapshot(STORAGE_KEYS.INVENTORY, []);
  const medList = Array.isArray(medicines)
    ? medicines
    : getSnapshot(STORAGE_KEYS.MEDICINES, []);
  const medMap = new Map(medList.map((m) => [String(m.id), m]));
  const thresholdList = Array.isArray(thresholds)
    ? thresholds
    : getSnapshot(STORAGE_KEYS.THRESHOLDS, []);
  const thresholdMap = new Map();
  thresholdList.forEach((t) => {
    if (t.facility_id && t.medicine_id) {
      thresholdMap.set(`${t.facility_id}:${t.medicine_id}`, Number(t.threshold ?? 50));
    }
  });

  const baseList = Array.isArray(existingNotifications) ? existingNotifications : [];
  const checkList = [...baseList];
  const addedNotifications = [];

  const medicineBuckets = new Map();
  const expiryCandidates = [];

  (invSource || []).forEach((row) => {
    if (!row || !row.medicine_id || isDisposedLot(row) || isReturnedLot(row)) return;
    const rowFacilityId = String(row.facility_id || "").trim();
    if (!rowFacilityId) return;

    // BHW only ever receives notifications for their own assigned Barangay Health Center.
    // CHO (PHARMA_I / PHARMA_II) monitors stock alerts across CHO + every active Barangay Health Center.
    if (isBhwRole && rowFacilityId !== ownFacilityId) return;
    if (!isBhwRole && !isChoRole && rowFacilityId !== ownFacilityId) return;

    const facilityObj = row.facility || facilityMap.get(rowFacilityId) || null;
    if (facilityObj?.status && facilityObj.status !== "ACTIVE") return;
    if (isChoRole && facilityList.length > 0 && !facilityMap.has(rowFacilityId)) return;

    const qty = Number(row.quantity || 0);
    const medId = String(row.medicine_id);
    const medObj = row.medicine || medMap.get(medId) || null;
    const medLabel = getMedicineName({ medicine: medObj });
    const expiry = getExpiryStatus(row);
    const rowFacilityName =
      facilityObj?.facility_name ||
      row.facility_name ||
      (rowFacilityId === ownFacilityId ? activeProfile.facility_name : "") ||
      "Health Center";

    if (qty > 0 && (!ownFacilityId || rowFacilityId === ownFacilityId) && (expiry.key === "EXPIRING" || expiry.key === "EXPIRED")) {
      expiryCandidates.push({
        lotId: row.id,
        batchNumber: row.batch_number || "N/A",
        expirationDate: row.expiration_date,
        quantity: qty,
        medId,
        medLabel,
        genericName: medObj?.generic_name || "",
        facilityId: rowFacilityId,
        facilityName: rowFacilityName,
        facilityCode: facilityObj?.facility_code || "",
        expiryKey: expiry.key,
        daysLeft: expiry.days,
      });
    }

    const bucketKey = `${rowFacilityId}:${medId}`;
    if (!medicineBuckets.has(bucketKey)) {
      medicineBuckets.set(bucketKey, {
        facilityId: rowFacilityId,
        facilityName: rowFacilityName,
        facilityCode: facilityObj?.facility_code || "",
        medId,
        medLabel,
        genericName: medObj?.generic_name || "",
        usableQty: 0,
        threshold:
          thresholdMap.get(bucketKey) ??
          (row.threshold !== undefined && row.threshold !== null ? Number(row.threshold) : 50),
      });
    }
    const bucket = medicineBuckets.get(bucketKey);
    if (qty > 0 && expiry.key !== "EXPIRED") {
      bucket.usableQty += qty;
    }
    if (row.threshold !== undefined && row.threshold !== null && !thresholdMap.has(bucketKey)) {
      bucket.threshold = Number(row.threshold);
    }
  });

  const appendAlertIfNew = (metaKey, title, message, meta = {}, { persistRemote = true } = {}) => {
    const sessionKey = `${activeProfile.id}:${metaKey}`;
    if (emittedAlertKeysThisSession.has(sessionKey)) return;

    const dedupPrefix =
      meta.medLabel && meta.facilityName ? `${meta.medLabel} at ${meta.facilityName} is ` : "";
    const alreadyExists = checkList.some((n) => {
      if (!n || n.user_id !== activeProfile.id) return false;
      if (String(n.meta_key || "") === metaKey) return true;
      const nDate = toLocalDateKey(n.created_at);
      if (nDate !== todayKey) return false;
      const sameTitle =
        n.title === title ||
        (title === "Critical Stock Alert" && n.title === "Critical Low Stock Alert");
      if (!sameTitle) return false;
      if (n.message === message) return true;
      return Boolean(dedupPrefix && String(n.message || "").startsWith(dedupPrefix));
    });
    if (alreadyExists) {
      emittedAlertKeysThisSession.add(sessionKey);
      return;
    }

    emittedAlertKeysThisSession.add(sessionKey);

    const notifId = createUuid() || metaKey;
    const notif = {
      id: notifId,
      user_id: activeProfile.id,
      title,
      message,
      is_read: false,
      created_at: new Date().toISOString(),
      recipient_first_name: activeProfile.first_name || meta.facilityName || "City Health Office",
      recipient_last_name: activeProfile.last_name || "",
      recipient_role: activeProfile.role,
      recipient_facility_id: activeProfile.facility_id || ownFacilityId || meta.facilityId || null,
      target_facility_id: meta.facilityId || ownFacilityId || null,
      facility_name: meta.facilityName || activeProfile.facility_name || "City Health Office",
      facility_code: meta.facilityCode || activeProfile.facility_code || "",
      medicine_name: meta.genericName || meta.medLabel || "",
      category: "low_stock",
      meta_key: metaKey,
    };
    addedNotifications.push(notif);
    checkList.unshift(notif);
    if (persistRemote) {
      void tryPersistOwnNotification(notif, activeProfile);
    }
  };

  // When online, PostgreSQL triggers (trg_inventory_low_critical_stock_notify and
  // trg_threshold_low_critical_stock_notify) are the single authoritative source of
  // Low/Critical Stock alerts. Evaluating local snapshots while online can race between
  // STORAGE_KEYS.THRESHOLDS and STORAGE_KEYS.INVENTORY and persist ghost alerts.
  if (!isCurrentNetworkOnline()) {
    for (const bucket of medicineBuckets.values()) {
      if (bucket.threshold <= 0) continue;
      const stockState = getStockStatus({
        quantity: bucket.usableQty,
        threshold: bucket.threshold,
      });
      if (stockState.key === "CRITICAL" || stockState.key === "LOW") {
        const title =
          stockState.key === "CRITICAL" ? "Critical Stock Alert" : "Low Stock Alert";
        const message =
          bucket.usableQty === 0
            ? `${bucket.medLabel} at ${bucket.facilityName} is out of stock (0 remaining; min: ${bucket.threshold}).`
            : stockState.key === "CRITICAL"
              ? `${bucket.medLabel} at ${bucket.facilityName} is critically low (${bucket.usableQty} remaining; min: ${bucket.threshold}).`
              : `${bucket.medLabel} at ${bucket.facilityName} is low (${bucket.usableQty} remaining; min: ${bucket.threshold}).`;
        appendAlertIfNew(
          `stock-alert-${bucket.facilityId}-${bucket.medId}-${stockState.key}-${todayKey}`,
          title,
          message,
          bucket,
          { persistRemote: false }
        );
      }
    }
  }

  for (const lot of expiryCandidates) {
    const title =
      lot.expiryKey === "EXPIRED" ? "Expired Medicine Batch Alert" : "Expiring Medicine Batch Alert";
    const statusText =
      lot.expiryKey === "EXPIRED"
        ? `expired on ${lot.expirationDate}`
        : lot.daysLeft === 0
          ? `expires today (${lot.expirationDate})`
          : `expires in ${lot.daysLeft} day${lot.daysLeft === 1 ? "" : "s"} (${lot.expirationDate})`;
    const message = `${lot.medLabel} (Batch ${lot.batchNumber}, ${lot.quantity} units) at ${lot.facilityName} ${statusText}.`;
    appendAlertIfNew(`expiry-alert-${lot.lotId}-${todayKey}`, title, message, lot);
  }

  if (addedNotifications.length > 0) {
    saveSnapshot(STORAGE_KEYS.NOTIFICATIONS, checkList);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("prds:notifications-changed"));
    }
  }

  return {
    addedNotifications,
    mergedNotifications: checkList,
  };
}

export const getNotificationData = async () => {
  let activeProfile;
  try {
    activeProfile = getCachedUserSession()?.profile || null;
  } catch {
    activeProfile = null;
  }

  // Ensure scheduled program notifications are up to date from cached programs
  try {
    const cachedPrograms = getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []);
    if (cachedPrograms.length > 0) {
      await ensureScheduledProgramNotifications(cachedPrograms, activeProfile);
    }
  } catch (progNotifErr) {
    console.warn("Could not check scheduled program notifications:", progNotifErr);
  }

  if (!isCurrentNetworkOnline()) {
    const cachedNotifications = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
    const cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    const { mergedNotifications: afterPending } = await ensurePendingApprovalAndRequestNotifications({
      profile: activeProfile,
      existingNotifications: cachedNotifications,
      facilities: cachedFacilities,
    });
    const { mergedNotifications } = await ensureLowStockAndExpiryNotifications({
      profile: activeProfile,
      existingNotifications: afterPending,
      facilities: cachedFacilities,
    });
    return {
      facilities: cachedFacilities,
      notifications: mergedNotifications,
    };
  }

  try {
    const isPharmaIi = activeProfile?.role === "PHARMA_II";
    const isChoRole = activeProfile?.role === "PHARMA_II" || activeProfile?.role === "PHARMA_I";

    const [notificationsResult, facilitiesResult, pendingUsersRes, pendingRequestsRes] = await Promise.all([
      supabase.rpc("get_visible_notifications"),
      supabase
        .from("facilities")
        .select("id, facility_name, facility_code")
        .eq("status", "ACTIVE")
        .order("facility_name", { ascending: true }),
      isPharmaIi
        ? supabase
            .from("profiles")
            .select("id, first_name, last_name, email, phone_number, role, facility_id, status, created_at, facility:facilities(id, facility_name, facility_code)")
            .eq("status", "PENDING")
            .not("facility_id", "is", null)
        : Promise.resolve({ data: null, error: null }),
      isChoRole
        ? supabase
            .from("medicine_requests")
            .select("id, facility_id, requested_by, status, request_source, request_date, facility:facilities(id, facility_name, facility_code), requester:profiles!medicine_requests_requested_by_fkey(first_name, last_name), items:medicine_request_items(id)")
            .eq("status", "PENDING")
        : Promise.resolve({ data: null, error: null }),
    ]);

    const firstError = notificationsResult.error || facilitiesResult.error;

    if (firstError) {
      throw firstError;
    }

    const remoteNotifications = notificationsResult.data || [];
    const facilities = facilitiesResult.data || [];
    const cachedNotifications = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
    const cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);

    // Merge: prioritize remote, but preserve any local/offline notifications not yet in remote
    const remoteIds = new Set(remoteNotifications.map((n) => String(n.id)));
    const preservedLocal = cachedNotifications.filter((n) => n && !remoteIds.has(String(n.id)));
    const combinedNotifications = [...remoteNotifications, ...preservedLocal].map((n) => {
      const parsedAlert = parseStockAlertNotification(n, facilities, cachedMedicines);
      if (!parsedAlert) return n;
      return {
        ...n,
        target_facility_id: parsedAlert.facilityId || n.target_facility_id || n.recipient_facility_id || null,
        facility_name: parsedAlert.facilityName || n.facility_name,
        medicine_name: parsedAlert.medicineName || n.medicine_name || "",
      };
    });

    saveSnapshot(STORAGE_KEYS.FACILITIES, facilities);

    const { mergedNotifications: afterPending } = await ensurePendingApprovalAndRequestNotifications({
      profile: activeProfile,
      existingNotifications: combinedNotifications,
      facilities,
      pendingUsers: !pendingUsersRes?.error && Array.isArray(pendingUsersRes?.data) ? pendingUsersRes.data : null,
      pendingRequests: !pendingRequestsRes?.error && Array.isArray(pendingRequestsRes?.data) ? pendingRequestsRes.data : null,
    });

    const { mergedNotifications } = await ensureLowStockAndExpiryNotifications({
      profile: activeProfile,
      existingNotifications: afterPending,
      facilities,
      medicines: cachedMedicines,
    });

    saveSnapshot(STORAGE_KEYS.NOTIFICATIONS, mergedNotifications);

    return {
      facilities,
      notifications: mergedNotifications,
    };
  } catch (err) {
    console.warn("getNotificationData online fetch failed, using snapshot:", err);
    const cachedNotifications = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
    const cachedFacilities = getSnapshot(STORAGE_KEYS.FACILITIES, []);
    const { mergedNotifications: afterPending } = await ensurePendingApprovalAndRequestNotifications({
      profile: activeProfile,
      existingNotifications: cachedNotifications,
      facilities: cachedFacilities,
    });
    const { mergedNotifications } = await ensureLowStockAndExpiryNotifications({
      profile: activeProfile,
      existingNotifications: afterPending,
      facilities: cachedFacilities,
    });
    return {
      facilities: cachedFacilities,
      notifications: mergedNotifications,
      error: err,
    };
  }
};

export const updateOwnNotificationReadStatus = async (...args) => {
  const { isRead, notificationId, profileId } = normalizeNotificationReadArgs(args);
  // Optimistically update snapshot
  try {
    const cached = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
    const updated = cached.map((n) =>
      n.id === notificationId ? { ...n, is_read: isRead } : n
    );
    saveSnapshot(STORAGE_KEYS.NOTIFICATIONS, updated);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("prds:notifications-changed"));
    }
  } catch (optErr) {
    console.warn("Optimistic notification read update failed:", optErr);
  }

  if (isCurrentNetworkOnline()) {
    try {
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: isRead })
        .eq("id", notificationId)
        .eq("user_id", profileId);

      if (!error) {
        return;
      }
      if (!isConnectivityError(error)) {
        throw error;
      }
    } catch (onlineErr) {
      console.warn("Online notification update failed, queuing for offline sync:", onlineErr);
      if (!isConnectivityError(onlineErr)) {
        throw onlineErr;
      }
    }
  }

  // Queue for offline sync
  await enqueueMutation({
    userId: profileId,
    mutationType: "UPDATE",
    target: "notifications",
    payload: {
      id: notificationId,
      values: { is_read: isRead },
    },
  });
};

export const updateAllOwnNotificationsReadStatus = async ({
  profileId,
  isRead,
  notificationIds = null,
} = {}) => {
  if (!profileId) return { updatedIds: [] };

  const targetReadState = Boolean(isRead);
  const cached = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
  const explicitIdSet = Array.isArray(notificationIds)
    ? new Set(notificationIds.map((id) => String(id)))
    : null;

  const targetIds = (Array.isArray(cached) ? cached : [])
    .filter((n) => {
      if (!n || String(n.user_id) !== String(profileId)) return false;
      if (explicitIdSet && !explicitIdSet.has(String(n.id))) return false;
      return Boolean(n.is_read) !== targetReadState;
    })
    .map((n) => String(n.id));

  const effectiveIds =
    targetIds.length > 0
      ? targetIds
      : Array.isArray(notificationIds)
        ? notificationIds.map((id) => String(id))
        : [];

  if (effectiveIds.length === 0) {
    return { updatedIds: [] };
  }

  const effectiveIdSet = new Set(effectiveIds);

  try {
    const updatedSnapshot = (Array.isArray(cached) ? cached : []).map((n) =>
      n &&
      String(n.user_id) === String(profileId) &&
      effectiveIdSet.has(String(n.id))
        ? { ...n, is_read: targetReadState }
        : n
    );
    saveSnapshot(STORAGE_KEYS.NOTIFICATIONS, updatedSnapshot);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("prds:notifications-changed"));
    }
  } catch (optErr) {
    console.warn("Optimistic bulk notification read update failed:", optErr);
  }

  const remoteUuidIds = effectiveIds.filter((id) => UUID_REGEX.test(id));
  if (remoteUuidIds.length === 0) {
    return { updatedIds: effectiveIds };
  }

  const enqueueChunkedFallback = async (idsToQueue) => {
    for (const id of idsToQueue) {
      await enqueueMutation({
        userId: profileId,
        mutationType: "UPDATE",
        target: "notifications",
        payload: {
          id,
          values: { is_read: targetReadState },
        },
      });
    }
  };

  if (isCurrentNetworkOnline()) {
    const chunkSize = 100;
    for (let i = 0; i < remoteUuidIds.length; i += chunkSize) {
      const chunk = remoteUuidIds.slice(i, i + chunkSize);
      try {
        const { error } = await supabase
          .from("notifications")
          .update({ is_read: targetReadState })
          .eq("user_id", profileId)
          .in("id", chunk);

        if (error) {
          if (!isConnectivityError(error)) {
            throw error;
          }
          await enqueueChunkedFallback(remoteUuidIds.slice(i));
          return { updatedIds: effectiveIds, isOfflineQueued: true };
        }
      } catch (onlineErr) {
        if (!isConnectivityError(onlineErr)) {
          throw onlineErr;
        }
        await enqueueChunkedFallback(remoteUuidIds.slice(i));
        return { updatedIds: effectiveIds, isOfflineQueued: true };
      }
    }
    return { updatedIds: effectiveIds };
  }

  await enqueueChunkedFallback(remoteUuidIds);
  return { updatedIds: effectiveIds, isOfflineQueued: true };
};
