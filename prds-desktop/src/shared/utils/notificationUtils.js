export const notificationCategories = [
  { value: "all", label: "All Notifications" },
  { value: "self", label: "My Notifications" },
  { value: "facility", label: "Facility Notifications" },
  { value: "programs", label: "Other Programs" },
  { value: "low_stock", label: "Low Stock" },
  { value: "requests", label: "Requests" },
  { value: "system", label: "System" },
];

export const notificationReadFilters = [
  { value: "all", label: "All statuses" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" },
];

export const notificationDateModes = [
  { value: "all", label: "All Dates" },
  { value: "specific", label: "Specific Date" },
  { value: "range", label: "Date Range" },
];

export const normalizeNotificationReadArgs = (args = []) => {
  const [firstArg, positionalReadState, positionalProfileId] = args;

  if (firstArg && typeof firstArg === "object") {
    return {
      notificationId: firstArg.notificationId,
      isRead: firstArg.isRead,
      profileId: firstArg.profileId,
    };
  }

  return {
    notificationId: firstArg,
    isRead: positionalReadState,
    profileId: positionalProfileId,
  };
};

const facilityKeywords = [
  "stock",
  "inventory",
  "request",
  "transfer",
  "dispens",
  "medicine",
  "expir",
  "facility",
  "program",
  "outreach",
];

export const getLocalDateString = (dateValue = new Date()) => {
  if (!dateValue) {
    return "";
  }

  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

export const HEADER_NOTIFICATIONS_CLEAR_PREFIX = "prds_header_notifications_cleared:";

export const readHeaderNotificationsClearState = (storage, userId) => {
  if (!storage || !userId) return null;
  try {
    const raw = storage.getItem(`${HEADER_NOTIFICATIONS_CLEAR_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

export const writeHeaderNotificationsClearState = (storage, userId, state) => {
  if (!storage || !userId || !state) return;
  try {
    storage.setItem(`${HEADER_NOTIFICATIONS_CLEAR_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // Storage unavailable — ignore.
  }
};

export const filterDailyHeaderNotifications = (
  notifications = [],
  { todayKey = getLocalDateString(new Date()), clearedState = null } = {}
) => {
  if (!Array.isArray(notifications) || !todayKey) return [];

  const hasValidClearForToday =
    Boolean(clearedState) &&
    clearedState.date === todayKey &&
    Boolean(clearedState.clearedAt);
  const clearedAtMs = hasValidClearForToday
    ? new Date(clearedState.clearedAt).getTime()
    : Number.NaN;

  return notifications.filter((notification) => {
    if (!notification?.created_at) return false;
    if (getLocalDateString(notification.created_at) !== todayKey) {
      return false;
    }
    if (hasValidClearForToday && !Number.isNaN(clearedAtMs)) {
      const createdAtMs = new Date(notification.created_at).getTime();
      if (!Number.isNaN(createdAtMs) && createdAtMs <= clearedAtMs) {
        return false;
      }
    }
    return true;
  });
};

export const getNotificationCategory = (notification) => {
  const searchableText = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();

  if (
    searchableText.includes("low stock") ||
    searchableText.includes("critical") ||
    searchableText.includes("expir")
  ) {
    return "low_stock";
  }

  if (searchableText.includes("request")) {
    return "requests";
  }

  if (searchableText.includes("transfer")) {
    return "transfers";
  }

  if (
    searchableText.includes("program") ||
    searchableText.includes("outreach") ||
    notification.category === "programs"
  ) {
    return "programs";
  }

  if (
    notification.category === "facility" ||
    searchableText.includes("facility") ||
    searchableText.includes("station") ||
    searchableText.includes("health center") ||
    searchableText.includes("referred")
  ) {
    return "facility";
  }

  return "system";
};

export const isFacilityNotification = (notification) => {
  const searchableText = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();

  return Boolean(notification.recipient_facility_id) &&
    facilityKeywords.some((keyword) => searchableText.includes(keyword));
};

export const canFilterNotificationsByAllRoles = (role) => {
  return role === "PHARMA_II";
};

export const getVisibleNotifications = (notifications = [], profile) => {
  if (!profile?.id) {
    return [];
  }

  if (profile.role === "PHARMA_II") {
    return notifications;
  }

  return notifications.filter((notification) => notification.user_id === profile.id);
};

export const parseStockAlertNotification = (
  notification = {},
  facilities = [],
  medicines = []
) => {
  if (!notification || getNotificationCategory(notification) !== "low_stock") {
    return null;
  }

  const titleLower = String(notification.title || "").toLowerCase();
  const message = String(notification.message || "");
  const messageLower = message.toLowerCase();
  const isExpired = titleLower.includes("expired") || messageLower.includes("expired on ");
  const isExpiring = !isExpired && (titleLower.includes("expiring") || messageLower.includes("is expiring") || messageLower.includes("expires "));
  const isCritical =
    !isExpired &&
    !isExpiring &&
    (titleLower.includes("critical") ||
      messageLower.includes("critically low") ||
      messageLower.includes("out of stock"));

  // Parse remaining units & threshold from concise "(N remaining; min: T)" or legacy "(N usable units left vs threshold of T)"
  const conciseStockMatch = message.match(/\((\d+)\s+remaining;\s*min:\s*(\d+)\)/i);
  const legacyStockMatch = !conciseStockMatch
    ? message.match(/\((\d+)\s+usable units left vs threshold of\s+(\d+)\)/i)
    : null;
  const stockMatch = conciseStockMatch || legacyStockMatch;
  const remainingUnits = stockMatch ? Number(stockMatch[1]) : null;
  const threshold = stockMatch ? Number(stockMatch[2]) : null;
  const isOutOfStock = !isExpired && !isExpiring && (messageLower.includes("out of stock") || remainingUnits === 0);

  const batchMatch = message.match(/\(Batch\s+([^,]+),\s*(\d+)\s+units?\)/i);
  const batchNumber = batchMatch ? batchMatch[1].trim() : null;
  const batchUnits = batchMatch ? Number(batchMatch[2]) : null;
  const expiryDateMatch = message.match(/(?:expired on|expires (?:today|in \d+ days?))\s*\(?(\d{4}-\d{2}-\d{2})\)?/i) ||
    message.match(/is expiring on\s+(\d{4}-\d{2}-\d{2})/i);
  const expirationDate = expiryDateMatch ? expiryDateMatch[1] : null;
  const daysLeftMatch = message.match(/(\d+)\s+day(?:s)?\s*(?:left|\()/i);
  const daysLeft = messageLower.includes("expires today")
    ? 0
    : daysLeftMatch
      ? Number(daysLeftMatch[1])
      : null;

  const stockFilter = isExpired ? "ALL" : isExpiring ? "EXPIRING" : isCritical ? "CRITICAL" : "LOW";
  const inventoryTab = isExpired ? "EXPIRED" : "DISPENSABLE";
  const specificBadgeLabel = isExpired
    ? "Expired Batch"
    : isExpiring
      ? "Expiring Soon"
      : isOutOfStock
        ? "Out of Stock"
        : isCritical
          ? "Critical Stock"
          : "Low Stock";
  const badgeTone = isExpired || isCritical ? "red" : "amber";

  const facilityList = Array.isArray(facilities) ? facilities : [];
  let matchedFacility = null;

  const explicitFacilityId = notification.target_facility_id || notification.alert_facility_id;
  if (explicitFacilityId) {
    matchedFacility =
      facilityList.find((f) => String(f?.id) === String(explicitFacilityId)) || {
        id: explicitFacilityId,
        facility_name: notification.facility_name || "",
      };
  }

  if (!matchedFacility && facilityList.length > 0) {
    // Match longest facility name first so substring names cannot collide cleanly.
    const sortedFacilities = [...facilityList]
      .filter((f) => f?.facility_name)
      .sort((a, b) => b.facility_name.length - a.facility_name.length);

    matchedFacility =
      sortedFacilities.find((f) => {
        const facLower = f.facility_name.toLowerCase();
        return (
          messageLower.includes(` at ${facLower} is `) ||
          messageLower.includes(` at ${facLower} `) ||
          messageLower.endsWith(` at ${facLower}`) ||
          messageLower.includes(facLower)
        );
      }) || null;
  }

  let extractedMedicineLabel = String(notification.medicine_name || "").trim();
  if (!extractedMedicineLabel) {
    const atIndex = message.indexOf(" at ");
    const batchIndex = message.indexOf(" (Batch ");
    if (batchIndex > 0 && (atIndex === -1 || batchIndex < atIndex)) {
      extractedMedicineLabel = message.slice(0, batchIndex).trim();
    } else if (atIndex > 0) {
      extractedMedicineLabel = message.slice(0, atIndex).trim();
    }
  }

  // Prefer the canonical generic_name when available in the catalog so Inventory search matches reliably
  // even when brand_name sits between generic_name and dosage in buildInventoryRowSearchText.
  let filterMedicineName = extractedMedicineLabel;
  if (Array.isArray(medicines) && medicines.length > 0 && extractedMedicineLabel) {
    const labelLower = extractedMedicineLabel.toLowerCase();
    const sortedMeds = [...medicines]
      .filter((m) => m?.generic_name)
      .sort((a, b) => b.generic_name.length - a.generic_name.length);
    const matchedMed = sortedMeds.find((m) => {
      const genericLower = String(m.generic_name).trim().toLowerCase();
      const dosageLower = String(m.dosage || "").trim().toLowerCase();
      const fullLower = dosageLower ? `${genericLower} ${dosageLower}` : genericLower;
      return labelLower === fullLower || labelLower === genericLower || labelLower.startsWith(`${genericLower} `);
    });
    if (matchedMed?.generic_name) {
      filterMedicineName = matchedMed.generic_name;
    }
  }

  const facilityId = matchedFacility?.id || notification.recipient_facility_id || null;
  const facilityName =
    matchedFacility?.facility_name || notification.facility_name || "";

  return {
    facilityId,
    facilityName,
    medicineName: filterMedicineName,
    medicineLabel: extractedMedicineLabel || filterMedicineName,
    remainingUnits,
    threshold,
    batchNumber,
    batchUnits,
    expirationDate,
    daysLeft,
    stockFilter,
    inventoryTab,
    isCritical,
    isOutOfStock,
    isExpired,
    isExpiring,
    specificBadgeLabel,
    badgeTone,
  };
};

const ROLE_DISPLAY_LABELS = {
  PHARMA_II: "Pharmacist II",
  PHARMA_I: "Pharmacist I",
  BHW: "Barangay Health Worker",
};

const getAccountDisplayName = (notification = {}) =>
  `${notification.recipient_first_name || ""} ${notification.recipient_last_name || ""}`.trim() ||
  "Staff Account";

const matchFacilityNameInText = (text = "", facilities = []) => {
  if (!text || !Array.isArray(facilities) || facilities.length === 0) return null;
  const lower = String(text).toLowerCase();
  const sorted = [...facilities]
    .filter((f) => f?.facility_name)
    .sort((a, b) => b.facility_name.length - a.facility_name.length);
  return sorted.find((f) => lower.includes(f.facility_name.toLowerCase())) || null;
};

export const getNotificationCategoryDetails = (
  notification = {},
  {
    facilities = [],
    medicines = [],
    viewerRole = "",
    currentUserId = null,
    parsedStockAlert = null,
    programInfo = null,
    requestInfo = null,
  } = {}
) => {
  const category = getNotificationCategory(notification);
  const titleLower = String(notification.title || "").toLowerCase();
  const message = String(notification.message || "");
  const messageLower = message.toLowerCase();
  const accountName = getAccountDisplayName(notification);
  const accountRole = ROLE_DISPLAY_LABELS[notification.recipient_role] || "";
  const isOtherUserRow = Boolean(
    viewerRole === "PHARMA_II" &&
    currentUserId &&
    notification.user_id &&
    String(notification.user_id) !== String(currentUserId)
  );

  if (category === "low_stock") {
    const parsed =
      parsedStockAlert || parseStockAlertNotification(notification, facilities, medicines);
    const facilityName =
      parsed?.facilityName || notification.facility_name || "Assigned Facility";
    const medicineLabel = parsed?.medicineLabel || parsed?.medicineName || "Medicine";

    let stockLevelValue = "Check facility stock";
    let stockLevelSubtext = "";
    if (parsed?.isExpired || parsed?.isExpiring) {
      stockLevelValue = parsed.batchNumber
        ? `Batch ${parsed.batchNumber}${parsed.batchUnits != null ? ` · ${parsed.batchUnits} units` : ""}`
        : parsed.isExpired
          ? "Expired batch"
          : "Expiring batch";
      stockLevelSubtext = parsed.expirationDate
        ? parsed.isExpired
          ? `Expired on ${parsed.expirationDate}`
          : parsed.daysLeft === 0
            ? `Expires today (${parsed.expirationDate})`
            : parsed.daysLeft != null
              ? `Expires on ${parsed.expirationDate} (${parsed.daysLeft}d left)`
              : `Expiry date: ${parsed.expirationDate}`
        : "";
    } else if (parsed?.remainingUnits != null) {
      stockLevelValue =
        parsed.remainingUnits === 0
          ? "0 units left (Out of stock)"
          : `${parsed.remainingUnits} unit${parsed.remainingUnits === 1 ? "" : "s"} remaining`;
      stockLevelSubtext =
        parsed.threshold != null ? `Minimum threshold: ${parsed.threshold} units` : "";
    }

    const detailCards = [
      { label: "Facility", value: facilityName },
      { label: "Medicine", value: medicineLabel },
      {
        label: parsed?.isExpired || parsed?.isExpiring ? "Batch & Expiry" : "Stock Level",
        value: stockLevelValue,
        subtext: stockLevelSubtext,
      },
    ];
    if (isOtherUserRow) {
      detailCards.push({
        label: "Alerted Staff",
        value: accountName,
        subtext: accountRole,
      });
    }

    const cardMetaItems = [
      medicineLabel,
      parsed?.isExpired || parsed?.isExpiring
        ? parsed?.expirationDate
          ? `${parsed.isExpired ? "Expired" : "Exp."} ${parsed.expirationDate}`
          : stockLevelValue
        : parsed?.remainingUnits != null
          ? parsed.threshold != null
            ? `${parsed.remainingUnits} / ${parsed.threshold} units`
            : `${parsed.remainingUnits} left`
          : null,
      facilityName,
      isOtherUserRow ? `Alerted: ${accountName}` : null,
      notification.is_read ? "Read" : "Unread",
    ].filter(Boolean);

    return {
      category,
      badgeLabel: parsed?.specificBadgeLabel || "Low Stock",
      badgeTone: parsed?.badgeTone || "amber",
      displayFacilityName: facilityName,
      detailCards,
      cardMetaItems,
    };
  }

  if (category === "requests") {
    const matchedFac = matchFacilityNameInText(message, facilities);
    const displayFacilityName =
      matchedFac?.facility_name || notification.facility_name || "Health Center";
    const reqNum = requestInfo?.requestNumber || null;
    const itemCount = Array.isArray(requestInfo?.items) ? requestInfo.items.length : 0;

    const detailCards = [
      {
        label: titleLower.includes("new") || messageLower.includes("submitted")
          ? "Requesting Facility"
          : "Health Center",
        value: displayFacilityName,
      },
      {
        label: "Alerted Staff",
        value: accountName,
        subtext: accountRole,
      },
    ];
    if (reqNum) {
      detailCards.unshift({
        label: "Request Reference",
        value: reqNum,
        subtext: itemCount > 0 ? `${itemCount} medicine${itemCount === 1 ? "" : "s"}` : "",
      });
    }

    return {
      category,
      badgeLabel: "Request",
      badgeTone: "amber",
      displayFacilityName,
      detailCards,
      cardMetaItems: [
        reqNum,
        displayFacilityName,
        isOtherUserRow ? accountName : accountRole || accountName,
        notification.is_read ? "Read" : "Unread",
      ].filter(Boolean),
    };
  }

  if (category === "programs") {
    const facilityName = notification.facility_name || "City Health Office - City of Naga";
    const detailCards = [
      { label: "Managing Facility", value: facilityName },
      programInfo?.programDate
        ? {
            label: "Program Schedule",
            value: programInfo.programName || "Outreach Program",
            subtext: `Scheduled: ${programInfo.programDate}`,
          }
        : { label: "Alerted Staff", value: accountName, subtext: accountRole },
    ];
    if (programInfo?.programDate && isOtherUserRow) {
      detailCards.push({ label: "Alerted Staff", value: accountName, subtext: accountRole });
    }

    return {
      category,
      badgeLabel: "Other Program",
      badgeTone: "amber",
      displayFacilityName: facilityName,
      detailCards,
      cardMetaItems: [
        programInfo?.programName,
        facilityName,
        isOtherUserRow ? accountName : null,
        notification.is_read ? "Read" : "Unread",
      ].filter(Boolean),
    };
  }

  if (category === "facility") {
    const matchedFac = matchFacilityNameInText(message, facilities);
    const displayFacilityName =
      matchedFac?.facility_name || notification.facility_name || "Barangay Health Center";
    const isReferral = titleLower.includes("referred") || messageLower.includes("referred to");

    return {
      category,
      badgeLabel: isReferral ? "Referral" : "Facility",
      badgeTone: "teal",
      displayFacilityName,
      detailCards: [
        {
          label: isReferral ? "Referred Health Center" : "Facility",
          value: displayFacilityName,
        },
        {
          label: "Alerted Staff",
          value: accountName,
          subtext: accountRole,
        },
      ],
      cardMetaItems: [
        displayFacilityName,
        isOtherUserRow ? accountName : accountRole || accountName,
        notification.is_read ? "Read" : "Unread",
      ].filter(Boolean),
    };
  }

  const matchedFac = matchFacilityNameInText(message, facilities);
  const displayFacilityName =
    matchedFac?.facility_name || notification.facility_name || "City Health Office - City of Naga";
  const isRegistration =
    titleLower.includes("registration") ||
    messageLower.includes("account approval") ||
    messageLower.includes("credential review");

  return {
    category,
    badgeLabel: isRegistration ? "Registration" : "System",
    badgeTone: "emerald",
    displayFacilityName,
    detailCards: [
      {
        label: isRegistration ? "Applied Facility" : "Facility",
        value: displayFacilityName,
      },
      {
        label: isRegistration ? "Reviewed By" : "Notified Staff",
        value: accountName,
        subtext: accountRole,
      },
    ],
    cardMetaItems: [
      displayFacilityName,
      accountRole ? `${accountName} (${accountRole})` : accountName,
      notification.is_read ? "Read" : "Unread",
    ].filter(Boolean),
  };
};

export const getStockAlertNavigationTarget = (
  notification,
  { profile = null, facilities = [], medicines = [] } = {}
) => {
  const parsed = parseStockAlertNotification(notification, facilities, medicines);
  if (!parsed) return null;

  const isBhw = profile?.role === "BHW";
  if (isBhw) {
    const ownFacilityId = profile?.facility_id || null;
    if (
      ownFacilityId &&
      parsed.facilityId &&
      String(parsed.facilityId) !== String(ownFacilityId)
    ) {
      return null;
    }

    return {
      path: "/inventory-bhw",
      state: {
        filterMedicineName: parsed.medicineName || undefined,
        stockFilter: parsed.stockFilter,
        inventoryTab: parsed.inventoryTab,
      },
      ...parsed,
      facilityId: ownFacilityId || parsed.facilityId,
      isBhw: true,
    };
  }

  return {
    path: "/inventory",
    state: {
      facilityFilter: parsed.facilityId || undefined,
      facilityId: parsed.facilityId || undefined,
      filterMedicineName: parsed.medicineName || undefined,
      stockFilter: parsed.stockFilter,
      inventoryTab: parsed.inventoryTab,
    },
    ...parsed,
    isBhw: false,
  };
};

export const matchesNotificationFilters = (
  notification,
  {
    category = "all",
    currentUserId,
    dateMode = "all",
    endDate = "",
    facilityId = "ALL",
    keyword = "",
    readFilter = "all",
    roleFilter = "ALL",
    specificDate = "",
    startDate = "",
  } = {}
) => {
  const normalizedKeyword = (keyword || "").trim().toLowerCase();
  const searchableText = [
    notification.title,
    notification.message,
    notification.recipient_first_name,
    notification.recipient_last_name,
    notification.recipient_email,
    notification.recipient_phone_number,
    notification.facility_name,
    notification.facility_code,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (normalizedKeyword && !searchableText.includes(normalizedKeyword)) {
    return false;
  }

  if (category === "self" && notification.user_id !== currentUserId) {
    return false;
  }

  if (
    category === "facility" &&
    !(isFacilityNotification(notification) || getNotificationCategory(notification) === "facility")
  ) {
    return false;
  }

  if (
    category &&
    !["all", "self", "facility"].includes(category) &&
    getNotificationCategory(notification) !== category
  ) {
    return false;
  }

  if (readFilter === "read" && !notification.is_read) {
    return false;
  }

  if (readFilter === "unread" && notification.is_read) {
    return false;
  }

  if (roleFilter && roleFilter !== "ALL" && notification.recipient_role !== roleFilter) {
    return false;
  }

  if (facilityId && facilityId !== "ALL") {
    const effectiveFacilityId = notification.target_facility_id || notification.recipient_facility_id;
    if (effectiveFacilityId !== facilityId) {
      return false;
    }
  }

  return matchesNotificationDateFilter(notification, {
    dateMode,
    endDate,
    specificDate,
    startDate,
  });
};

export const matchesNotificationDateFilter = (
  notification,
  { dateMode = "all", endDate = "", specificDate = "", startDate = "" }
) => {
  if (dateMode === "all") {
    return true;
  }

  const notificationDate = getLocalDateString(notification.created_at);

  if (!notificationDate) {
    return false;
  }

  if (dateMode === "specific") {
    return !specificDate || notificationDate === specificDate;
  }

  if (dateMode === "range") {
    return (
      (!startDate || notificationDate >= startDate) &&
      (!endDate || notificationDate <= endDate)
    );
  }

  return true;
};

export const getNotificationPanelLabel = ({
  category,
  categoryOptions = notificationCategories,
  dateMode = "all",
  endDate = "",
  facilities = [],
  facilityId,
  readFilter,
  readOptions = notificationReadFilters,
  roleFilter,
  roleOptions = [],
  specificDate = "",
  startDate = "",
}) => {
  const parts = [];
  const selectedCategory = categoryOptions.find((option) => option.value === category);
  const selectedReadFilter = readOptions.find((option) => option.value === readFilter);
  const selectedRole = roleOptions.find((option) => option.value === roleFilter);
  const selectedFacility = facilities.find((facility) => facility.id === facilityId);

  parts.push(selectedCategory?.label || "Notifications");

  if (selectedReadFilter && selectedReadFilter.value !== "all") {
    parts.push(selectedReadFilter.label);
  }

  if (selectedRole && selectedRole.value !== "ALL") {
    parts.push(selectedRole.label);
  }

  if (selectedFacility) {
    parts.push(selectedFacility.facility_name);
  }

  if (dateMode === "specific" && specificDate) {
    parts.push(specificDate);
  }

  if (dateMode === "range" && (startDate || endDate)) {
    parts.push(`${startDate || "Start"} to ${endDate || "Today"}`);
  }

  return parts.join(" - ");
};
