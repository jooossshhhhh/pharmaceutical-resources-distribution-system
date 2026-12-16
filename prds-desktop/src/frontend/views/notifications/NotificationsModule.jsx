import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import PaginationControls from "../../components/PaginationControls";
import AdminShell from "../../components/layout/AdminShell";
import ModalShell from "../../components/ModalShell";
import { useAuth } from "../../context/useAuth";
import { logoutUser } from "@backend/services/auth/authService";
import { usePaginatedRows } from "../../hooks/usePaginatedRows";
import { formatDateTime } from "@shared/utils/dashboardUtils";
import {
  AuditBadge,
  AuditDateField,
  AuditDateGroup,
  AuditEventShell,
  AuditIcon,
  AuditListPanel,
  AuditMetaRow,
  AuditSelectField,
  AuditTimeline,
  CheckIcon,
} from "../shared/AuditInboxUi";
import { groupItemsByDate, getRelativeTime } from "@shared/utils/AuditInboxUtils";
import {
  getNotificationData,
  updateAllOwnNotificationsReadStatus,
  updateOwnNotificationReadStatus,
} from "@backend/services/notificationService";
import { getSnapshot, STORAGE_KEYS } from "@backend/database/snapshotStore";
import {
  canFilterNotificationsByAllRoles,
  getNotificationCategory,
  getNotificationCategoryDetails,
  getNotificationPanelLabel,
  getStockAlertNavigationTarget,
  getVisibleNotifications,
  matchesNotificationFilters,
  notificationDateModes,
} from "@shared/utils/notificationUtils";

const roleFilterOptions = [
  { value: "ALL", label: "All Roles" },
  { value: "PHARMA_II", label: "Pharmacist II" },
  { value: "PHARMA_I", label: "Pharmacist I" },
  { value: "BHW", label: "Barangay Health Worker" },
];

const roleLabels = {
  PHARMA_II: "Pharmacist II",
  PHARMA_I: "Pharmacist I",
  BHW: "Barangay Health Worker",
};

const notificationTypeFilters = [
  { value: "all", label: "All Types" },
  { value: "programs", label: "Other Programs" },
  { value: "low_stock", label: "Low Stock" },
  { value: "requests", label: "Requests" },
  { value: "facility", label: "Facility" },
  { value: "system", label: "System" },
];

const readFilterOptions = [
  { value: "all", label: "All Statuses" },
  { value: "unread", label: "Unread Only" },
  { value: "read", label: "Read Only" },
];

const getNotificationMeta = (category) => {
  const meta = {
    programs: {
      label: "Other Program",
      tone: "amber",
      icon: <ProgramIcon />,
    },
    low_stock: {
      label: "Low Stock",
      tone: "amber",
      icon: <AlertIcon />,
    },
    requests: {
      label: "Request",
      tone: "amber",
      icon: <RequestIcon />,
    },
    transfers: {
      label: "Transfer",
      tone: "blue",
      icon: <TransferIcon />,
    },
    facility: {
      label: "Facility",
      tone: "teal",
      icon: <FacilityIcon />,
    },
    system: {
      label: "System",
      tone: "emerald",
      icon: <SystemIcon />,
    },
  };

  return meta[category] || meta.system;
};

export default function NotificationsModule() {
  const { profile } = useAuth();
  const profileId = profile?.id;
  const profileRole = profile?.role;
  const [notifications, setNotifications] = useState(() => getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []));
  const [facilities, setFacilities] = useState(() => getSnapshot(STORAGE_KEYS.FACILITIES, []));
  const [selectedNotification, setSelectedNotification] = useState(null);

  // Filters State
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("all");
  const [readFilter, setReadFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [facilityId, setFacilityId] = useState("ALL");
  const [dateMode, setDateMode] = useState("all");
  const [specificDate, setSpecificDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [isLoading, setIsLoading] = useState(() => getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []).length === 0);
  const [savingNotificationId, setSavingNotificationId] = useState("");
  const [isUpdatingAllRead, setIsUpdatingAllRead] = useState(false);
  const [error, setError] = useState("");

  const canFilterByAllRoles = canFilterNotificationsByAllRoles(profileRole);
  const effectiveRoleFilter = canFilterByAllRoles ? roleFilter : "ALL";
  const effectiveFacilityId = canFilterByAllRoles ? facilityId : "ALL";

  const visibleNotifications = useMemo(() => {
    return getVisibleNotifications(notifications, profile);
  }, [notifications, profile]);

  const allowedRoleOptions = useMemo(() => {
    return canFilterByAllRoles ? roleFilterOptions : [];
  }, [canFilterByAllRoles]);

  // Quick Pill Counts
  const counts = useMemo(() => {
    const total = visibleNotifications.length;
    let unread = 0;
    let programsCount = 0;
    let lowStock = 0;
    let requests = 0;
    let transfers = 0;
    let facility = 0;
    let system = 0;

    for (const notification of visibleNotifications) {
      if (!notification.is_read) unread++;
      const cat = getNotificationCategory(notification);
      if (cat === "programs") programsCount++;
      else if (cat === "low_stock") lowStock++;
      else if (cat === "requests") requests++;
      else if (cat === "transfers") transfers++;
      else if (cat === "facility") facility++;
      else system++;
    }

    return { total, unread, programs: programsCount, lowStock, requests, transfers, facility, system };
  }, [visibleNotifications]);

  // Count active advanced filters
  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (effectiveRoleFilter !== "ALL") count++;
    if (effectiveFacilityId !== "ALL") count++;
    if (dateMode !== "all") count++;
    return count;
  }, [effectiveRoleFilter, effectiveFacilityId, dateMode]);

  const hasAnyFiltersActive = useMemo(() => {
    return (
      effectiveRoleFilter !== "ALL" ||
      effectiveFacilityId !== "ALL" ||
      dateMode !== "all"
    );
  }, [effectiveRoleFilter, effectiveFacilityId, dateMode]);

  const panelLabel = useMemo(() => {
    return getNotificationPanelLabel({
      category,
      categoryOptions: notificationTypeFilters,
      dateMode,
      endDate,
      facilities,
      facilityId: effectiveFacilityId,
      roleFilter: effectiveRoleFilter,
      roleOptions: allowedRoleOptions,
      specificDate,
      startDate,
    });
  }, [
    allowedRoleOptions,
    category,
    dateMode,
    effectiveFacilityId,
    effectiveRoleFilter,
    endDate,
    facilities,
    specificDate,
    startDate,
  ]);

  const filteredNotifications = useMemo(() => {
    return visibleNotifications.filter((notification) => {
      return matchesNotificationFilters(notification, {
        category,
        currentUserId: profileId,
        dateMode,
        endDate,
        facilityId: effectiveFacilityId,
        keyword,
        readFilter,
        roleFilter: effectiveRoleFilter,
        specificDate,
        startDate,
      });
    });
  }, [
    category,
    dateMode,
    effectiveFacilityId,
    effectiveRoleFilter,
    endDate,
    keyword,
    profileId,
    readFilter,
    specificDate,
    startDate,
    visibleNotifications,
  ]);

  const {
    currentPage,
    paginatedRows: paginatedNotifications,
    pageSize,
    setCurrentPage,
    totalCount,
    totalPages,
  } = usePaginatedRows(filteredNotifications);

  const groupedNotifications = useMemo(() => {
    return groupItemsByDate(paginatedNotifications, (item) => item.created_at);
  }, [paginatedNotifications]);

  const loadNotifications = useCallback(async () => {
    const cachedNotifications = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
    if (cachedNotifications.length === 0) {
      setIsLoading(true);
    }
    setError("");

    try {
      const data = await getNotificationData(profileId);
      if (data.error) {
        setError(`Notifications could not be refreshed: ${data.error.message || data.error}`);
      }
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      if (Array.isArray(data.facilities)) {
        setFacilities(data.facilities);
      }
    } catch (loadError) {
      if (cachedNotifications.length === 0) {
        setError(loadError.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      loadNotifications();
    }, 0);

    const handleNotificationsChanged = () => {
      const snapshot = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
      if (Array.isArray(snapshot)) {
        setNotifications(snapshot);
      }
    };

    window.addEventListener("prds:notifications-changed", handleNotificationsChanged);

    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener("prds:notifications-changed", handleNotificationsChanged);
    };
  }, [loadNotifications]);

  const toggleNotificationReadStatus = async (notification) => {
    setSavingNotificationId(notification.id);
    const nextReadStatus = !notification.is_read;

    try {
      await updateOwnNotificationReadStatus({
        notificationId: notification.id,
        isRead: nextReadStatus,
        profileId,
      });
      setNotifications((currentNotifications) =>
        currentNotifications.map((item) =>
          item.id === notification.id
            ? { ...item, is_read: nextReadStatus }
            : item
        )
      );
      if (selectedNotification?.id === notification.id) {
        setSelectedNotification((prev) => (prev ? { ...prev, is_read: nextReadStatus } : null));
      }
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingNotificationId("");
    }
  };

  // Scope bulk read/unread to active non-read-tab filters when filtered, or all own visible notifications otherwise
  const hasContentFilters =
    Boolean(keyword.trim()) ||
    (category && category !== "all") ||
    effectiveFacilityId !== "ALL" ||
    effectiveRoleFilter !== "ALL" ||
    dateMode !== "all";

  const bulkTargetSource = hasContentFilters ? filteredNotifications : visibleNotifications;

  const ownUnreadTargetIds = useMemo(
    () =>
      bulkTargetSource
        .filter((item) => item && item.user_id === profileId && !item.is_read)
        .map((item) => item.id),
    [bulkTargetSource, profileId]
  );

  const handleMarkAllRead = async () => {
    if (!profileId || ownUnreadTargetIds.length === 0 || isUpdatingAllRead) return;

    const targetIdSet = new Set(ownUnreadTargetIds.map((id) => String(id)));
    setIsUpdatingAllRead(true);
    setError("");
    try {
      await updateAllOwnNotificationsReadStatus({
        profileId,
        isRead: true,
        notificationIds: ownUnreadTargetIds,
      });
      setNotifications((currentNotifications) =>
        currentNotifications.map((item) =>
          item && item.user_id === profileId && targetIdSet.has(String(item.id))
            ? { ...item, is_read: true }
            : item
        )
      );
      if (
        selectedNotification &&
        selectedNotification.user_id === profileId &&
        targetIdSet.has(String(selectedNotification.id))
      ) {
        setSelectedNotification((prev) => (prev ? { ...prev, is_read: true } : null));
      }
    } catch (bulkError) {
      setError(bulkError.message);
    } finally {
      setIsUpdatingAllRead(false);
    }
  };

  const resetFilters = () => {
    setKeyword("");
    setCategory("all");
    setReadFilter("all");
    setDateMode("all");
    setEndDate("");
    setFacilityId("ALL");
    setRoleFilter("ALL");
    setSpecificDate("");
    setStartDate("");
  };

  // Facility name lookup for active chips
  const activeFacilityName = useMemo(() => {
    if (facilityId === "ALL") return null;
    const found = facilities.find((f) => f.id === facilityId);
    return found ? found.facility_name : "Selected Facility";
  }, [facilities, facilityId]);

  return (
    <AdminShell profile={profile} onSignOut={logoutUser}>
      {error && (
        <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      <div className="space-y-5">
        {/* Main Header & Toolbar Card */}
        <section className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-xs">
          {/* Header Row */}
          <div className="flex flex-col gap-3 border-b border-[#CFDDE0] px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.14em] text-[#1F4E5A]">
                Alerts & Updates
              </p>
              <h2 className="mt-0.5 text-lg font-black text-[#1B2B30]">
                Notifications
              </h2>
            </div>

            {/* Header Right Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#E5EFF1] px-3 py-1.5 text-xs font-black tabular-nums text-[#1B2B30]">
                {visibleNotifications.length} total
              </span>

              {counts.unread > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4C9F80]/30 bg-[#E8F5F1] px-3 py-1.5 text-xs font-black tabular-nums text-[#2D7A5D]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4C9F80] animate-pulse" />
                  {counts.unread} unread
                </span>
              )}

              {ownUnreadTargetIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={isLoading || isUpdatingAllRead}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CFDDE0] bg-white px-3 text-xs font-black text-[#1F4E5A] transition hover:bg-[#E8F5F1] hover:border-[#4C9F80]/40 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <CheckIcon className="h-3.5 w-3.5" />
                  <span>Mark all as read</span>
                </button>
              )}

              {/* Filter Button */}
              <button
                type="button"
                onClick={() => setShowFilters((prev) => !prev)}
                className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-black transition cursor-pointer ${
                  showFilters || activeAdvancedCount > 0
                    ? "border-[#1F4E5A] bg-[#EBF3F5] text-[#1F4E5A] shadow-xs ring-1 ring-[#1F4E5A]/30"
                    : "border-[#CFDDE0] bg-white text-[#5B7077] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
                aria-expanded={showFilters}
                aria-label="Toggle notifications filter"
              >
                <FilterIcon className="h-3.5 w-3.5" />
                <span>Filter</span>
                {activeAdvancedCount > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1F4E5A] px-1 text-[10px] font-black text-white">
                    {activeAdvancedCount}
                  </span>
                )}
                <ChevronDownIcon
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    showFilters ? "rotate-180" : ""
                  }`}
                />
              </button>

              {/* Refresh Button */}
              <button
                type="button"
                onClick={loadNotifications}
                disabled={isLoading}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-linear-to-r from-[#1F4E5A] to-[#286575] border border-[#1F4E5A] px-3.5 text-xs font-black text-white shadow-xs transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshIcon className={isLoading ? "animate-spin" : ""} />
                Refresh
              </button>
            </div>
          </div>

          {/* Search and Quick Filter Pills */}
          <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Search Input */}
            <div className="relative min-w-0 w-full sm:w-72 md:w-80 lg:w-[22rem] xl:w-[26rem]">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400">
                <SearchIcon className="h-4 w-4" />
              </span>
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Search alerts, title, user, facility..."
                className="h-9 w-full rounded-lg border border-neutral-200 bg-white pl-9 pr-8 text-xs font-semibold text-[#0d1117] outline-none transition placeholder:text-neutral-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Quick Pills */}
            <div className="flex flex-nowrap shrink-0 items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {/* All Pill */}
              <button
                type="button"
                onClick={() => {
                  setCategory("all");
                  setReadFilter("all");
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "all" && readFilter === "all"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>All</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "all" && readFilter === "all"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.total}
                </span>
              </button>

              {/* Unread Pill */}
              <button
                type="button"
                onClick={() => {
                  setReadFilter((prev) => (prev === "unread" ? "all" : "unread"));
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  readFilter === "unread"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Unread</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    readFilter === "unread"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.unread}
                </span>
              </button>

              {/* Other Programs Pill */}
              <button
                type="button"
                onClick={() => {
                  setCategory((prev) => (prev === "programs" ? "all" : "programs"));
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "programs"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Other Programs</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "programs"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.programs || 0}
                </span>
              </button>

              {/* Low Stock Pill */}
              <button
                type="button"
                onClick={() => {
                  setCategory((prev) => (prev === "low_stock" ? "all" : "low_stock"));
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "low_stock"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Low Stock</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "low_stock"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.lowStock}
                </span>
              </button>

              {/* Requests Pill */}
              <button
                type="button"
                onClick={() => {
                  setCategory((prev) => (prev === "requests" ? "all" : "requests"));
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "requests"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Requests</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "requests"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.requests}
                </span>
              </button>

              {/* Facility Pill */}
              <button
                type="button"
                onClick={() => {
                  setCategory((prev) => (prev === "facility" ? "all" : "facility"));
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "facility"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Facility</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "facility"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.facility}
                </span>
              </button>
            </div>
          </div>

          {/* Active Filter Removable Tags (Shown whenever advanced filters are active) */}
          {hasAnyFiltersActive && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#CFDDE0] bg-[#F9FBFB] px-4 py-2 text-xs">
              <span className="font-bold text-[#5B7077]">Active filters:</span>

              {effectiveRoleFilter !== "ALL" && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#CFDDE0] bg-white px-2 py-0.5 font-bold text-[#1B2B30]">
                  Role: {roleLabels[effectiveRoleFilter] || effectiveRoleFilter}
                  <button
                    type="button"
                    onClick={() => setRoleFilter("ALL")}
                    className="ml-1 text-[#5B7077] hover:text-red-600 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              )}

              {effectiveFacilityId !== "ALL" && activeFacilityName && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#CFDDE0] bg-white px-2 py-0.5 font-bold text-[#1B2B30]">
                  Facility: {activeFacilityName}
                  <button
                    type="button"
                    onClick={() => setFacilityId("ALL")}
                    className="ml-1 text-[#5B7077] hover:text-red-600 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              )}

              {dateMode !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#CFDDE0] bg-white px-2 py-0.5 font-bold text-[#1B2B30]">
                  Date: {notificationDateModes.find((m) => m.value === dateMode)?.label || dateMode}
                  <button
                    type="button"
                    onClick={() => {
                      setDateMode("all");
                      setSpecificDate("");
                      setStartDate("");
                      setEndDate("");
                    }}
                    className="ml-1 text-[#5B7077] hover:text-red-600 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={resetFilters}
                className="ml-auto font-black text-[#1F4E5A] hover:text-[#286575] hover:underline cursor-pointer"
              >
                Reset All
              </button>
            </div>
          )}

          {/* Collapsible Advanced Filters Drawer */}
          {showFilters && (
            <div className="border-t border-neutral-200 bg-neutral-50/40 px-4 py-3 transition-all">
              <div className="pb-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500">
                  Advanced Filters
                </span>
              </div>

              {canFilterByAllRoles ? (
                <>
                  <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                    <AuditSelectField
                      compact
                      label="Role"
                      value={roleFilter}
                      onChange={setRoleFilter}
                      options={allowedRoleOptions}
                    />
                    <AuditSelectField
                      compact
                      label="Facility"
                      value={facilityId}
                      onChange={setFacilityId}
                      options={[
                        { value: "ALL", label: "All Facilities" },
                        ...facilities.map((facility) => ({
                          value: facility.id,
                          label: facility.facility_name,
                        })),
                      ]}
                    />
                    <AuditSelectField
                      compact
                      label="Read Status"
                      value={readFilter}
                      onChange={setReadFilter}
                      options={readFilterOptions}
                    />
                    <AuditSelectField
                      compact
                      label="Date Range"
                      value={dateMode}
                      onChange={setDateMode}
                      options={notificationDateModes}
                    />
                  </div>

                  <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-neutral-200/60 pt-2.5">
                    {dateMode !== "all" ? (
                      <div className="grid w-full gap-2.5 sm:max-w-sm sm:grid-cols-2">
                        {dateMode === "specific" ? (
                          <AuditDateField
                            compact
                            label="Select Date"
                            value={specificDate}
                            onChange={setSpecificDate}
                          />
                        ) : (
                          <>
                            <AuditDateField
                              compact
                              label="Start Date"
                              value={startDate}
                              onChange={setStartDate}
                            />
                            <AuditDateField
                              compact
                              label="End Date"
                              value={endDate}
                              onChange={setEndDate}
                            />
                          </>
                        )}
                      </div>
                    ) : (
                      <div />
                    )}

                    <div className="ml-auto flex items-center gap-2">
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="h-8 rounded-lg px-3 text-xs font-bold text-neutral-600 transition hover:bg-neutral-200 hover:text-black cursor-pointer"
                      >
                        Clear Filters
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowFilters(false)}
                        className="btn-primary h-8 rounded-lg px-4 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                      >
                        Apply & Close
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                  <div className="flex flex-wrap items-end gap-2.5">
                    <div className="w-full sm:w-48">
                      <AuditSelectField
                        compact
                        label="Read Status"
                        value={readFilter}
                        onChange={setReadFilter}
                        options={readFilterOptions}
                      />
                    </div>
                    <div className="w-full sm:w-48">
                      <AuditSelectField
                        compact
                        label="Date Range"
                        value={dateMode}
                        onChange={setDateMode}
                        options={notificationDateModes}
                      />
                    </div>
                    {dateMode === "specific" && (
                      <div className="w-full sm:w-44">
                        <AuditDateField
                          compact
                          label="Select Date"
                          value={specificDate}
                          onChange={setSpecificDate}
                        />
                      </div>
                    )}
                    {dateMode === "range" && (
                      <>
                        <div className="w-full sm:w-44">
                          <AuditDateField
                            compact
                            label="Start Date"
                            value={startDate}
                            onChange={setStartDate}
                          />
                        </div>
                        <div className="w-full sm:w-44">
                          <AuditDateField
                            compact
                            label="End Date"
                            value={endDate}
                            onChange={setEndDate}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="h-9 rounded-lg px-3 text-xs font-bold text-neutral-600 transition hover:bg-neutral-200 hover:text-black cursor-pointer"
                    >
                      Clear Filters
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowFilters(false)}
                      className="btn-primary h-9 rounded-lg px-4 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                    >
                      Apply & Close
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Notification List Section */}
        <div className="min-w-0">
          <AuditListPanel
            label={panelLabel}
            count={paginatedNotifications.length}
            isLoading={isLoading}
            emptyTitle="No notifications match this view"
            emptyDescription="Try another notification type, facility, role, keyword, or date range."
            footer={
              !isLoading && totalCount > 0 ? (
                <PaginationControls
                  currentPage={currentPage}
                  itemLabel="notifications"
                  onPageChange={setCurrentPage}
                  pageSize={pageSize}
                  totalCount={totalCount}
                  totalPages={totalPages}
                />
              ) : null
            }
          >
            <AuditTimeline>
              {groupedNotifications.map((group) => (
                <AuditDateGroup key={group.label} label={group.label}>
                  {group.items.map((notification) => (
                    <NotificationCard
                      key={notification.id}
                      currentUserId={profileId}
                      viewerRole={profileRole}
                      facilities={facilities}
                      isSaving={savingNotificationId === notification.id}
                      notification={notification}
                      onToggleRead={toggleNotificationReadStatus}
                      onSelect={setSelectedNotification}
                    />
                  ))}
                </AuditDateGroup>
              ))}
            </AuditTimeline>
          </AuditListPanel>
        </div>
      </div>

      {/* Full View Notification Modal */}
      {selectedNotification && (
        <NotificationDetailModal
          notification={selectedNotification}
          currentUserId={profileId}
          profile={profile}
          facilities={facilities}
          viewerRole={profileRole}
          isSaving={savingNotificationId === selectedNotification.id}
          onToggleRead={toggleNotificationReadStatus}
          onClose={() => setSelectedNotification(null)}
        />
      )}
    </AdminShell>
  );
}

function NotificationCard({
  currentUserId,
  viewerRole,
  facilities = [],
  isSaving,
  notification,
  onToggleRead,
  onSelect,
}) {
  const category = getNotificationCategory(notification);
  const baseMeta = getNotificationMeta(category);
  const canUpdateReadStatus = notification.user_id === currentUserId;
  const categoryDetails = useMemo(
    () =>
      getNotificationCategoryDetails(notification, {
        facilities:
          Array.isArray(facilities) && facilities.length > 0
            ? facilities
            : getSnapshot(STORAGE_KEYS.FACILITIES, []),
        medicines: getSnapshot(STORAGE_KEYS.MEDICINES, []),
        viewerRole,
        currentUserId,
      }),
    [notification, facilities, viewerRole, currentUserId]
  );
  const meta = {
    ...baseMeta,
    label: categoryDetails.badgeLabel || baseMeta.label,
    tone: categoryDetails.badgeTone || baseMeta.tone,
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect?.(notification)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect?.(notification);
        }
      }}
      className="group block text-left outline-none cursor-pointer rounded-xl transition-all"
    >
      <AuditEventShell isUnread={!notification.is_read} tone={meta.tone}>
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
          <AuditIcon tone={meta.tone}>{meta.icon}</AuditIcon>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {!notification.is_read && (
                    <span
                      className="h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-100 shrink-0"
                      title="Unread alert"
                    />
                  )}
                  <h3 className={`min-w-0 break-words text-sm ${!notification.is_read ? "font-black text-[#0d1117]" : "font-bold text-neutral-800"} transition-colors group-hover:text-emerald-700 [overflow-wrap:anywhere]`}>
                    {notification.title}
                  </h3>
                  <AuditBadge tone={meta.tone}>{meta.label}</AuditBadge>
                </div>
                <p className="mt-1 min-w-0 break-words text-sm leading-6 text-[#42474e] [overflow-wrap:anywhere]">
                  {notification.message}
                </p>
              </div>
              <div className="shrink-0 text-left lg:text-right">
                <p className="text-xs font-black text-[#0d1117]">
                  {getRelativeTime(notification.created_at)}
                </p>
                <p className="mt-1 text-[11px] font-semibold text-neutral-400">
                  {formatDateTime(new Date(notification.created_at))}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-start lg:justify-end gap-2">
                  {canUpdateReadStatus && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleRead(notification);
                      }}
                      disabled={isSaving}
                      aria-label={
                        notification.is_read
                          ? "Mark notification as unread"
                          : "Mark notification as read"
                      }
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-[11px] font-black text-[#0d1117] transition hover:bg-[#eff4ff] disabled:cursor-not-allowed disabled:text-neutral-400 cursor-pointer"
                    >
                      {!notification.is_read && <CheckIcon />}
                      {isSaving
                        ? "Saving"
                        : notification.is_read
                          ? "Mark unread"
                          : "Mark read"}
                    </button>
                  )}
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-neutral-400 transition-colors group-hover:text-emerald-600">
                    <span>View details</span>
                    <ChevronRightIcon className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </div>
            </div>
            <AuditMetaRow items={categoryDetails.cardMetaItems} />
          </div>
        </div>
      </AuditEventShell>
    </div>
  );
}

function NotificationDetailModal({
  notification,
  currentUserId,
  profile,
  facilities = [],
  viewerRole,
  isSaving,
  onToggleRead,
  onClose,
}) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const category = notification ? getNotificationCategory(notification) : "system";
  const baseMeta = getNotificationMeta(category);
  const canUpdateReadStatus = Boolean(notification && notification.user_id === currentUserId);

  const stockAlertTarget = useMemo(() => {
    if (!notification) return null;
    const cachedMedicines = getSnapshot(STORAGE_KEYS.MEDICINES, []);
    const facilityList =
      Array.isArray(facilities) && facilities.length > 0
        ? facilities
        : getSnapshot(STORAGE_KEYS.FACILITIES, []);
    return getStockAlertNavigationTarget(notification, {
      profile: profile || { id: currentUserId, role: viewerRole },
      facilities: facilityList,
      medicines: cachedMedicines,
    });
  }, [notification, facilities, profile, currentUserId, viewerRole]);

  const programInfo = useMemo(() => {
    if (!notification) return null;
    const isProgramNotif =
      category === "programs" ||
      (notification.title && notification.title.toLowerCase().includes("program")) ||
      (notification.message && notification.message.toLowerCase().includes("program"));

    if (!isProgramNotif) return null;

    const cachedPrograms = getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []);
    let matchingProg = null;

    if (notification.program_id) {
      matchingProg = cachedPrograms.find((p) => String(p.id) === String(notification.program_id));
    }
    if (!matchingProg) {
      matchingProg = cachedPrograms.find((p) =>
        p.program_name && notification.message && notification.message.includes(p.program_name)
      );
    }

    return {
      program: matchingProg,
      programName: matchingProg?.program_name,
      programDate: matchingProg?.program_date,
      status: matchingProg?.status || "UPCOMING",
      medicines: matchingProg?.medicines || [],
    };
  }, [notification, category]);

  // Extract request reference if message relates to a medicine request
  const requestInfo = useMemo(() => {
    if (!notification) return null;
    const text = `${notification.title} ${notification.message}`;
    const reqNumMatch = text.match(/#RQ-([A-Z0-9]{8})/i) || text.match(/RQ-([A-Z0-9]{8})/i);
    const uuidMatch = text.match(/[0-9a-fA-F-]{36}/);
    const hex8Match = text.match(/request\s+([0-9a-fA-F]{8})/i);

    const targetPrefix = reqNumMatch
      ? reqNumMatch[1].toLowerCase()
      : hex8Match
        ? hex8Match[1].toLowerCase()
        : uuidMatch
          ? uuidMatch[0].slice(0, 8).toLowerCase()
          : null;

    if (!targetPrefix) return null;

    const cachedRequests = getSnapshot(STORAGE_KEYS.REQUESTS, []);
    const matchingReq = cachedRequests.find(
      (r) => r.id && (r.id.toLowerCase() === targetPrefix || r.id.toLowerCase().startsWith(targetPrefix))
    );

    if (!matchingReq) return null;

    const isReleaseEvent =
      notification.title === "Request Released" ||
      notification.message.toLowerCase().includes("released") ||
      matchingReq.status === "COMPLETED" ||
      matchingReq.status === "APPROVED";

    const fulfillments = matchingReq.fulfillments || [];
    const hasFulfillments = Array.isArray(fulfillments) && fulfillments.length > 0;

    const items = (matchingReq.items || []).map((item) => {
      const releasedQty = fulfillments
        .filter((f) => f.request_item_id === item.id)
        .reduce((sum, f) => sum + Number(f.quantity || 0), 0);

      const effectiveQuantity = isReleaseEvent && hasFulfillments ? releasedQty : item.quantity;

      return {
        ...item,
        requested_quantity: item.quantity,
        released_quantity: releasedQty,
        quantity: effectiveQuantity,
        display_quantity: effectiveQuantity,
      };
    });

    return {
      requestNumber: `#RQ-${matchingReq.id.slice(0, 8).toUpperCase()}`,
      fullUuid: matchingReq.id,
      items,
      isReleaseEvent,
    };
  }, [notification]);

  const categoryDetails = useMemo(() => {
    if (!notification) return null;
    const facilityList =
      Array.isArray(facilities) && facilities.length > 0
        ? facilities
        : getSnapshot(STORAGE_KEYS.FACILITIES, []);
    return getNotificationCategoryDetails(notification, {
      facilities: facilityList,
      medicines: getSnapshot(STORAGE_KEYS.MEDICINES, []),
      viewerRole,
      currentUserId,
      parsedStockAlert: stockAlertTarget,
      programInfo,
      requestInfo,
    });
  }, [notification, facilities, viewerRole, currentUserId, stockAlertTarget, programInfo, requestInfo]);

  const meta = {
    ...baseMeta,
    label: categoryDetails?.badgeLabel || baseMeta.label,
    tone: categoryDetails?.badgeTone || baseMeta.tone,
  };

  if (!notification) return null;

  const handleCopyId = () => {
    if (requestInfo?.requestNumber) {
      navigator.clipboard.writeText(requestInfo.requestNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <ModalShell labelledBy="notification-detail-title" onClose={onClose} panelClassName="max-w-xl">
      <div className="w-full rounded-2xl border border-neutral-200 bg-white shadow-2xl overflow-hidden text-left">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 bg-neutral-50/70">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                meta.tone === "red"
                  ? "border-red-200 bg-red-100/70 text-red-700"
                  : meta.tone === "amber"
                    ? "border-amber-200 bg-amber-100/70 text-amber-700"
                    : meta.tone === "blue"
                      ? "border-blue-200 bg-blue-100/70 text-blue-700"
                      : "border-emerald-200 bg-emerald-100/70 text-emerald-700"
              } shrink-0`}
            >
              {meta.icon}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="notification-detail-title" className="text-base font-black text-[#0d1117]">
                  {notification.title}
                </h3>
                <AuditBadge tone={meta.tone}>{meta.label}</AuditBadge>
                <span
                  className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                    notification.is_read
                      ? "bg-neutral-100 text-neutral-600 border border-neutral-200"
                      : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  }`}
                >
                  {notification.is_read ? "Read" : "Unread"}
                </span>
              </div>
              <p className="text-xs font-semibold text-neutral-500">
                {formatDateTime(new Date(notification.created_at))} • {getRelativeTime(notification.created_at)}
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {/* Stock Alert Inventory Redirect Callout */}
          {stockAlertTarget && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                stockAlertTarget.isCritical || stockAlertTarget.isExpired
                  ? "border-red-200 bg-red-50/70"
                  : "border-amber-200 bg-amber-50/70"
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <span
                  className={`text-[11px] font-black uppercase tracking-wider ${
                    stockAlertTarget.isCritical || stockAlertTarget.isExpired
                      ? "text-red-700"
                      : "text-amber-800"
                  }`}
                >
                  {stockAlertTarget.specificBadgeLabel ||
                    (stockAlertTarget.isExpired
                      ? "Expired Stock Alert"
                      : stockAlertTarget.isExpiring
                        ? "Expiring Batch Alert"
                        : stockAlertTarget.isCritical
                          ? "Critical Stock Alert"
                          : "Low Stock Alert")}
                </span>
                <p
                  className={`text-sm font-black truncate ${
                    stockAlertTarget.isCritical || stockAlertTarget.isExpired
                      ? "text-red-950"
                      : "text-amber-950"
                  }`}
                >
                  {stockAlertTarget.facilityName || "Assigned Health Center"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  navigate(stockAlertTarget.path, { state: stockAlertTarget.state });
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-xs transition cursor-pointer ${
                  stockAlertTarget.isCritical || stockAlertTarget.isExpired
                    ? "bg-[#D9826B] hover:bg-[#b55a42]"
                    : "bg-[#1F4E5A] hover:bg-[#286575]"
                }`}
              >
                <span>
                  {stockAlertTarget.isBhw
                    ? "View My Inventory"
                    : stockAlertTarget.facilityName &&
                        !stockAlertTarget.facilityName.toLowerCase().includes("city health office")
                      ? "Inspect Barangay Stock"
                      : "View CHO Inventory"}
                </span>
                <ChevronRightIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Program Overview Callout if program notification */}
          {programInfo && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-200/80 text-amber-900">
                    <ProgramIcon className="h-5 w-5" />
                  </span>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">
                      Outreach Program
                    </span>
                    <p className="text-sm font-black text-amber-950">
                      {programInfo.programName || "Scheduled Program"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    navigate("/other-programs");
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-amber-700 transition cursor-pointer"
                >
                  <span>Open Module</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </button>
              </div>
              {programInfo.medicines && programInfo.medicines.length > 0 && (
                <div className="rounded-lg border border-amber-200/80 bg-white/90 p-2.5">
                  <p className="text-[11px] font-bold text-amber-900 mb-1">
                    Reserved Stock Allocations:
                  </p>
                  <div className="space-y-1">
                    {programInfo.medicines.map((m, idx) => {
                      const medName = m.medicine?.generic_name || m.generic_name || "Medicine";
                      const qty = m.quantity_allocated ?? m.quantity_used ?? 0;
                      return (
                        <div key={idx} className="flex justify-between text-xs text-slate-700">
                          <span className="font-medium truncate">{medName}</span>
                          <span className="font-black text-amber-900 tabular-nums shrink-0">{Number(qty).toLocaleString()} units</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Registration Approval Callout for Pharmacist II */}
          {viewerRole === "PHARMA_II" &&
            ((notification.title || "").toLowerCase().includes("registration") ||
              (notification.message || "").toLowerCase().includes("account approval") ||
              (notification.message || "").toLowerCase().includes("credential review")) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="space-y-0.5">
                  <span className="text-[11px] font-black uppercase tracking-wider text-amber-800">
                    Account Verification
                  </span>
                  <p className="text-sm font-black text-amber-950">
                    Review Applicant Credentials
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    navigate("/users");
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-amber-700 transition cursor-pointer"
                >
                  <span>Open User Management</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

          {/* Transaction / Request ID Callout if request is recognized */}
          {requestInfo?.requestNumber && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <div className="space-y-0.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700">
                  Transaction / Request ID
                </span>
                <p className="text-base font-black text-emerald-950 font-mono tracking-tight">
                  {requestInfo.requestNumber}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-black text-emerald-900 shadow-xs hover:bg-emerald-100 transition cursor-pointer shrink-0"
                >
                  {copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-600" /> : <CopyIcon className="h-3.5 w-3.5 text-emerald-700" />}
                  {copied ? "Copied ID!" : "Copy ID"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    navigate("/requests");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4E5A] px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#286575] transition cursor-pointer"
                >
                  <span>Open Requests</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
            <h4 className="text-xs font-black uppercase tracking-wider text-neutral-400">
              Notification Message
            </h4>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-[#0d1117] break-words">
              {notification.message}
            </p>
          </div>

          <div
            className={`grid gap-3 ${
              (categoryDetails?.detailCards?.length || 0) >= 3
                ? "sm:grid-cols-3"
                : "sm:grid-cols-2"
            }`}
          >
            {(categoryDetails?.detailCards || []).map((card) => (
              <div key={card.label} className="rounded-xl border border-neutral-200 p-3.5 space-y-1">
                <span className="text-xs font-black uppercase tracking-wider text-neutral-400">
                  {card.label}
                </span>
                <p className="text-sm font-black text-[#0d1117] break-words">
                  {card.value}
                </p>
                {card.subtext && (
                  <p className="text-xs text-neutral-500 font-medium">
                    {card.subtext}
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Requested / Released Medicines Breakdown Table if available */}
          {requestInfo?.items && requestInfo.items.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-neutral-400">
                {requestInfo.isReleaseEvent ? "Released Medicines" : "Requested Medicines"} ({requestInfo.items.length})
              </h4>
              <div className="rounded-xl border border-neutral-200 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Medicine</th>
                      <th className="px-4 py-2.5">Dosage / Form</th>
                      <th className="px-4 py-2.5 text-right">
                        {requestInfo.isReleaseEvent ? "Release Quantity" : "Quantity"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {requestInfo.items.map((item, idx) => {
                      const med = item.medicine || {};
                      const genericName = med.generic_name || item.medicine_name || item.generic_name || "Medicine";
                      const brandName = med.brand_name;
                      const dosage = med.dosage || "—";
                      const qty = item.display_quantity != null ? item.display_quantity : (item.quantity != null ? item.quantity : "—");
                      return (
                        <tr key={idx} className="hover:bg-neutral-50/50">
                          <td className="px-4 py-2.5 font-bold text-[#0d1117]">
                            {genericName}
                            {brandName && <span className="text-neutral-400 font-normal ml-1">({brandName})</span>}
                          </td>
                          <td className="px-4 py-2.5 text-neutral-600 font-medium">
                            {dosage}
                          </td>
                          <td className="px-4 py-2.5 text-right font-black text-emerald-800 tabular-nums">
                            {qty} units
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-neutral-100 px-6 py-3.5 bg-neutral-50/70">
          {canUpdateReadStatus ? (
            <button
              type="button"
              onClick={() => onToggleRead(notification)}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0d1117] shadow-xs hover:bg-neutral-100 transition cursor-pointer disabled:cursor-not-allowed disabled:text-neutral-400"
            >
              {!notification.is_read && <CheckIcon />}
              {isSaving ? "Saving..." : notification.is_read ? "Mark as unread" : "Mark as read"}
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg bg-linear-to-r from-[#1F4E5A] to-[#286575] border border-[#1F4E5A] px-5 text-xs font-black text-white shadow-xs transition hover:brightness-105 active:scale-[0.99] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

// Icons
function FilterIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  );
}

function RefreshIcon({ className = "" }) {
  return (
    <svg className={`h-4 w-4 ${className}`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 5v4h4" />
      <path d="M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4" />
    </svg>
  );
}

function ChevronDownIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ChevronRightIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function SearchIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function CloseIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M12 9v4M12 17h.01" />
      <path d="M10.3 4.3 2.7 17.5A2 2 0 0 0 4.4 20h15.2a2 2 0 0 0 1.7-2.5L13.7 4.3a2 2 0 0 0-3.4 0Z" />
    </svg>
  );
}

function RequestIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M7 3h8l4 4v14H7V3Z" />
      <path d="M14 3v5h5M10 13h6M10 17h4" />
    </svg>
  );
}

function TransferIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8" />
      <path d="M9 12h6M13 9l3 3-3 3" />
    </svg>
  );
}

function SystemIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 3.4-.2-.1a1.7 1.7 0 0 0-2 .4l-.1.1a1.7 1.7 0 0 0-.5 1.2V22h-4v-.1a1.7 1.7 0 0 0-.5-1.2l-.1-.1a1.7 1.7 0 0 0-2-.4l-.2.1-2-3.4.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H4v-4h.2a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-3.4.2.1a1.7 1.7 0 0 0 2-.4l.1-.1A1.7 1.7 0 0 0 10.2 2V2h4v.1a1.7 1.7 0 0 0 .5 1.2l.1.1a1.7 1.7 0 0 0 2 .4l.2-.1 2 3.4-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4h-.2a1.7 1.7 0 0 0-1.6 1Z" />
    </svg>
  );
}

function FacilityIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M3 21h18M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M9 9h1M9 13h1M9 17h1M14 9h1M14 13h1M14 17h1" />
    </svg>
  );
}

function CopyIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function ProgramIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M8 2v4M16 2v4M3 10h18" />
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M12 14h4M12 18h2" />
    </svg>
  );
}
