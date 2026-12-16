export const USER_ACCOUNT_LOG_MODULE = "User Account";

export const roleOptions = [
  { value: "PHARMA_II", label: "Pharmacist II" },
  { value: "PHARMA_I", label: "Pharmacist I" },
  { value: "BHW", label: "Barangay Health Worker" },
];

export const statusOptions = [
  { value: "PENDING", label: "Pending" },
  { value: "ACTIVE", label: "Active" },
  { value: "DEACTIVATED", label: "Deactivated" },
];

export const moduleAccess = {
  "/users": ["PHARMA_II"],
  "/other-programs": ["PHARMA_II"],
  "/facilities": ["PHARMA_II"],
  "/stock-returns": ["BHW", "PHARMA_I", "PHARMA_II"],
  "/transfers": [],
};

export const canAccessModule = (role, path) => {
  const allowedRoles = moduleAccess[path];

  if (!allowedRoles) {
    return true;
  }

  return allowedRoles.includes(role);
};

export const getAllowedNavItems = (items, role) => {
  return items.filter((item) => {
    if (item.roles?.length) {
      return item.roles.includes(role);
    }

    return canAccessModule(role, item.path);
  });
};

export const formatDateTime = (date) => {
  if (!date) {
    return "-";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date instanceof Date ? date : new Date(date));
};

export const formatDate = (dateString) => {
  if (!dateString) {
    return "-";
  }

  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(dateString));
};

export const getRoleLabel = (role) => {
  return roleOptions.find((option) => option.value === role)?.label || role || "Unassigned";
};

export const getStatusLabel = (status) => {
  return statusOptions.find((option) => option.value === status)?.label || status || "Pending";
};

export const formatFacilityLabel = (facility) => {
  if (!facility) {
    return "No facility";
  }

  return `${facility.facility_name}${facility.facility_code ? ` (${facility.facility_code})` : ""}`;
};

export const getInitials = (user) => {
  const firstInitial = user?.first_name?.[0] || "U";
  const lastInitial = user?.last_name?.[0] || "M";

  return `${firstInitial}${lastInitial}`.toUpperCase();
};

export const getFullName = (user) => {
  return `${user?.first_name || ""} ${user?.last_name || ""}`.trim() || "Unnamed user";
};

export const isPhoneDerivedEmail = (email, phoneNumber) => {
  if (!email || !phoneNumber) {
    return false;
  }

  const [localPart] = email.split("@");
  return localPart?.replace(/\D/g, "") === phoneNumber.replace(/\D/g, "");
};

export const getDisplayEmail = (user) => {
  return isPhoneDerivedEmail(user?.email, user?.phone_number) ? "" : user?.email || "";
};

export const getDisplayPhone = (user) => {
  return user?.phone_number || "";
};

export const buildUserSummary = (users) => {
  return users.reduce(
    (counts, user) => {
      counts.total += 1;
      counts.pending += user.status === "PENDING" ? 1 : 0;
      counts.active += user.status === "ACTIVE" ? 1 : 0;
      counts.deactivated += user.status === "DEACTIVATED" ? 1 : 0;
      return counts;
    },
    {
      active: 0,
      deactivated: 0,
      pending: 0,
      total: 0,
    }
  );
};

export const filterUsers = (
  users,
  { facilityFilter = "ALL", roleFilter = "ALL", searchTerm = "", statusFilter = "ALL" } = {}
) => {
  const normalizedSearch = searchTerm.trim().toLowerCase();

  return users.filter((user) => {
    const searchableText = [
      getFullName(user),
      getDisplayEmail(user),
      getDisplayPhone(user),
      getRoleLabel(user.role),
      getStatusLabel(user.status),
      user.facility?.facility_name,
      user.facility?.facility_code,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const hasFacility = Boolean(user.facility_id || user.facility?.id || user.facility);
    const matchesFacility =
      facilityFilter === "ALL" ||
      user.facility_id === facilityFilter ||
      user.facility?.id === facilityFilter ||
      (facilityFilter === "NONE" && !hasFacility);

    return (
      (!normalizedSearch || searchableText.includes(normalizedSearch)) &&
      (statusFilter === "ALL" || user.status === statusFilter) &&
      (roleFilter === "ALL" || user.role === roleFilter) &&
      matchesFacility
    );
  });
};

export const hasUserStatusChanged = (currentStatus, nextStatus) => {
  const current = String(currentStatus || "").trim().toUpperCase();
  const next = String(nextStatus || "").trim().toUpperCase();
  return Boolean(next && current !== next);
};

export const getStatusChangeConfirmationMeta = (nextStatus) => {
  const normalized = String(nextStatus || "").trim().toUpperCase();

  if (normalized === "DEACTIVATED") {
    return {
      status: "DEACTIVATED",
      title: "Deactivate User Account",
      description:
        "Are you sure you want to deactivate this user account? Their access to PRDS will be revoked immediately.",
      confirmLabel: "Deactivate Account",
      tone: "danger",
    };
  }

  if (normalized === "ACTIVE") {
    return {
      status: "ACTIVE",
      title: "Activate User Account",
      description:
        "Are you sure you want to activate this user account? The user will immediately be able to sign in and access their assigned workspace.",
      confirmLabel: "Activate Account",
      tone: "emerald",
    };
  }

  return {
    status: "PENDING",
    title: "Mark Account as Pending",
    description:
      "Are you sure you want to mark this user account as Pending? The user will not be able to access operational modules until approved again.",
    confirmLabel: "Mark as Pending",
    tone: "amber",
  };
};

/**
 * Validates that an account has all required profile details and an assigned
 * facility before it can be approved / activated (`status === "ACTIVE"`).
 */
export const validateUserApprovalFields = (user, nextValues = {}) => {
  const targetStatus = String(nextValues.status ?? user?.status ?? "")
    .trim()
    .toUpperCase();

  if (targetStatus !== "ACTIVE") {
    return { valid: true, error: "", missingFields: [] };
  }

  const firstName = String(nextValues.first_name ?? user?.first_name ?? "").trim();
  const lastName = String(nextValues.last_name ?? user?.last_name ?? "").trim();
  const email = String(nextValues.email ?? user?.email ?? "").trim();
  const phone = String(nextValues.phone_number ?? user?.phone_number ?? "").trim();
  const role = String(nextValues.role ?? user?.role ?? "").trim();
  const facilityId = String(nextValues.facility_id ?? user?.facility_id ?? "").trim();

  const missingFields = [];
  if (!firstName) missingFields.push("First Name");
  if (!lastName) missingFields.push("Last Name");
  if (!email && !phone) missingFields.push("Email or Phone Number");
  if (!role) missingFields.push("Role");
  if (!facilityId) missingFields.push("Assigned Facility");

  if (missingFields.length === 0) {
    return { valid: true, error: "", missingFields: [] };
  }

  const error =
    missingFields.length === 1 && missingFields[0] === "Assigned Facility"
      ? "Please assign a facility to this user before approving their account."
      : `Please fulfill all required fields before approving this account (${missingFields.join(", ")}).`;

  return {
    valid: false,
    error,
    missingFields,
  };
};
