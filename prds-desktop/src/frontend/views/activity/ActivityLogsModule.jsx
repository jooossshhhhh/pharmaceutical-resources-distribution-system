import { useEffect, useMemo, useState } from "react";

import PaginationControls from "../../components/PaginationControls";
import AdminShell from "../../components/layout/AdminShell";
import ModalShell from "../../components/ModalShell";
import { useAuth } from "../../context/useAuth";
import { logoutUser } from "@backend/services/auth/authService";
import { usePaginatedRows } from "../../hooks/usePaginatedRows";
import { useDomainRefresh } from "../../hooks/useDomainRefresh";
import { PRDS_DOMAINS } from "@shared/utils/dataRefreshBus";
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
} from "../shared/AuditInboxUi";
import { groupItemsByDate, getRelativeTime } from "@shared/utils/AuditInboxUtils";
import { getActivityLogData } from "@backend/services/activityLogService";
import { getSnapshot, STORAGE_KEYS } from "@backend/database/snapshotStore";
import {
  activityDateModes,
  canFilterActivityLogsByAllRoles,
  getAllowedActivityLogRoleFilters,
  getActivityLogPanelLabel,
  getVisibleActivityLogs,
  isAdminActivityModule,
  isPatientActivityModule,
  isProgramActivityModule,
  isStockReturnActivityModule,
  matchesActivityLogFilters,
  enrichActivityDetails,
} from "@shared/utils/activityLogUtils";

const roleFilterOptions = [
  { value: "ALL", label: "All Roles" },
  { value: "PHARMA_II", label: "Pharmacist II" },
  { value: "PHARMA_I", label: "Pharmacist I" },
  { value: "BHW", label: "Barangay Health Worker" },
];

const activityRoleLabels = {
  PHARMA_II: "Pharmacist II",
  PHARMA_I: "Pharmacist I",
  BHW: "Barangay Health Worker",
};

const getFullName = (user) => {
  return `${user?.first_name || ""} ${user?.last_name || ""}`.trim() || "Unknown user";
};

const getActivityRoleLabel = (role) => activityRoleLabels[role] || "Unknown role";

const getLogTone = (module) => {
  if (module === "Inventory" || module === "Dispensing") {
    return "emerald";
  }

  if (
    module === "Medicine Request" ||
    module === "Facility" ||
    isProgramActivityModule(module)
  ) {
    return "amber";
  }

  if (
    module === "User Account" ||
    module === "Medicine Catalog" ||
    module === "Authentication" ||
    isStockReturnActivityModule(module)
  ) {
    return "blue";
  }

  if (isPatientActivityModule(module)) {
    return "purple";
  }

  return "slate";
};

export default function ActivityLogsModule() {
  const { profile } = useAuth();
  const [logs, setLogs] = useState(() => getSnapshot(STORAGE_KEYS.ACTIVITY_LOGS, []));
  const [facilities, setFacilities] = useState(() => getSnapshot(STORAGE_KEYS.FACILITIES, []));
  const [requests, setRequests] = useState(() => getSnapshot(STORAGE_KEYS.REQUESTS, []));
  const [patients, setPatients] = useState(() => getSnapshot(STORAGE_KEYS.PATIENTS, []));
  const [selectedLog, setSelectedLog] = useState(null);

  // Filters State
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("all");
  const [dateMode, setDateMode] = useState("all");
  const [endDate, setEndDate] = useState("");
  const [facilityId, setFacilityId] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [specificDate, setSpecificDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [isLoading, setIsLoading] = useState(() => getSnapshot(STORAGE_KEYS.ACTIVITY_LOGS, []).length === 0);
  const [error, setError] = useState("");

  const today = useMemo(() => formatDateTime(new Date()), []);
  const canFilterByAllRoles = canFilterActivityLogsByAllRoles(profile?.role);
  const effectiveRoleFilter = canFilterByAllRoles ? roleFilter : "ALL";
  const effectiveFacilityId = canFilterByAllRoles ? facilityId : "ALL";

  const allowedCategories = useMemo(
    () => getAllowedActivityLogRoleFilters(profile?.role),
    [profile?.role]
  );

  const visibleLogs = useMemo(() => {
    return getVisibleActivityLogs(logs, profile);
  }, [logs, profile]);

  const allowedRoleOptions = useMemo(() => {
    return canFilterByAllRoles ? roleFilterOptions : [];
  }, [canFilterByAllRoles]);

  // Quick Pill Counts
  const counts = useMemo(() => {
    const total = visibleLogs.length;
    let inventory = 0;
    let dispensing = 0;
    let requestsCount = 0;
    let patientsCount = 0;
    let programsCount = 0;
    let returnsCount = 0;
    let adminCount = 0;

    for (const log of visibleLogs) {
      if (log.module === "Inventory") inventory++;
      else if (log.module === "Dispensing") dispensing++;
      else if (log.module === "Medicine Request") requestsCount++;
      else if (isPatientActivityModule(log.module)) patientsCount++;
      else if (isProgramActivityModule(log.module)) programsCount++;
      else if (isStockReturnActivityModule(log.module)) returnsCount++;
      else if (isAdminActivityModule(log.module)) adminCount++;
    }

    return {
      total,
      inventory,
      dispensing,
      requests: requestsCount,
      patients: patientsCount,
      programs: programsCount,
      stockReturns: returnsCount,
      admin: adminCount,
    };
  }, [visibleLogs]);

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
    return getActivityLogPanelLabel({
      category,
      categoryOptions: allowedCategories,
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
    allowedCategories,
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

  const filteredLogs = useMemo(() => {
    return visibleLogs.filter((log) => {
      return (
        (effectiveRoleFilter === "ALL" || log.user?.role === effectiveRoleFilter) &&
        matchesActivityLogFilters(log, {
          category,
          currentUserId: profile?.id,
          dateMode,
          endDate,
          facilityId: effectiveFacilityId,
          keyword,
          selfOnly: false,
          specificDate,
          startDate,
          requests,
          facilities,
          patients,
        })
      );
    });
  }, [
    category,
    dateMode,
    effectiveFacilityId,
    effectiveRoleFilter,
    endDate,
    facilities,
    keyword,
    patients,
    profile?.id,
    requests,
    specificDate,
    startDate,
    visibleLogs,
  ]);

  const {
    currentPage,
    paginatedRows: paginatedLogs,
    pageSize,
    setCurrentPage,
    totalCount,
    totalPages,
  } = usePaginatedRows(filteredLogs);

  const groupedLogs = useMemo(() => {
    return groupItemsByDate(paginatedLogs, (log) => log.created_at);
  }, [paginatedLogs]);

  const loadLogs = async () => {
    const cachedLogs = getSnapshot(STORAGE_KEYS.ACTIVITY_LOGS, []);
    if (cachedLogs.length === 0) {
      setIsLoading(true);
    }
    setError("");

    try {
      const data = await getActivityLogData();
      if (data.error) {
        setError(`Activity logs could not be refreshed: ${data.error.message || data.error}`);
      }
      if (Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
      if (Array.isArray(data.facilities)) {
        setFacilities(data.facilities);
      }
      if (Array.isArray(data.requests)) {
        setRequests(data.requests);
      }
      if (Array.isArray(data.patients)) {
        setPatients(data.patients);
      }
    } catch (loadError) {
      if (cachedLogs.length === 0) {
        setError(loadError.message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      loadLogs();
    }, 0);

    return () => window.clearTimeout(timerId);
  }, []);

  useDomainRefresh(
    [
      PRDS_DOMAINS.ACTIVITY_LOGS,
      PRDS_DOMAINS.MEDICINES,
      PRDS_DOMAINS.FACILITIES,
      PRDS_DOMAINS.INVENTORY,
      PRDS_DOMAINS.REQUESTS,
      PRDS_DOMAINS.DISPENSING,
      PRDS_DOMAINS.STOCK_RETURNS,
      PRDS_DOMAINS.OTHER_PROGRAMS,
      PRDS_DOMAINS.PATIENTS,
      PRDS_DOMAINS.USERS,
    ],
    () => {
      loadLogs();
    }
  );

  const resetFilters = () => {
    setKeyword("");
    setCategory("all");
    setDateMode("all");
    setEndDate("");
    setFacilityId("ALL");
    setRoleFilter("ALL");
    setSpecificDate("");
    setStartDate("");
  };

  // Active facility name lookup
  const activeFacilityName = useMemo(() => {
    if (facilityId === "ALL") return null;
    const found = facilities.find((f) => f.id === facilityId);
    return found ? found.facility_name : "Selected Facility";
  }, [facilities, facilityId]);

  return (
    <AdminShell currentDateTime={today} profile={profile} onSignOut={logoutUser}>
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
                Accountability
              </p>
              <h2 className="mt-0.5 text-lg font-black text-[#1B2B30]">
                Activity log
              </h2>
            </div>

            {/* Header Right Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#E5EFF1] px-3 py-1.5 text-xs font-black tabular-nums text-[#1B2B30]">
                {visibleLogs.length} total
              </span>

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
                aria-label="Toggle activity log filters"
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
                onClick={loadLogs}
                disabled={isLoading}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-linear-to-r from-[#1F4E5A] to-[#286575] border border-[#1F4E5A] px-3.5 text-xs font-black text-white shadow-xs transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshIcon className={isLoading ? "animate-spin" : ""} />
                Refresh
              </button>
            </div>
          </div>

          {/* Search and Quick Activity Filter Pills */}
          <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Search Input */}
            <div className="relative min-w-0 w-full sm:w-72 md:w-80 lg:w-[22rem] xl:w-[26rem]">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5B7077]">
                <SearchIcon className="h-4 w-4" />
              </span>
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Search action, user, ID, facility..."
                className="h-9 w-full rounded-lg border border-[#CFDDE0] bg-white pl-9 pr-8 text-xs font-semibold text-[#1B2B30] outline-none transition placeholder:text-[#5B7077]/70 focus:border-[#1F4E5A] focus:ring-2 focus:ring-[#1F4E5A]/20"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B7077] hover:text-[#1B2B30] cursor-pointer"
                  aria-label="Clear search"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Quick Pills */}
            <div className="flex flex-nowrap shrink-0 items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {/* All Activity */}
              <button
                type="button"
                onClick={() => setCategory("all")}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "all"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>All</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "all"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.total}
                </span>
              </button>

              {/* Inventory */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "inventory" ? "all" : "inventory"))}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "inventory"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Inventory</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "inventory"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.inventory}
                </span>
              </button>

              {/* Dispensing */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "dispensing" ? "all" : "dispensing"))}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "dispensing"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Dispensing</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "dispensing"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.dispensing}
                </span>
              </button>

              {/* Medicine Requests */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "requests" ? "all" : "requests"))}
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

              {/* Patients */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "patients" ? "all" : "patients"))}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "patients"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Patients</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "patients"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.patients}
                </span>
              </button>

              {/* Other Programs */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "programs" ? "all" : "programs"))}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "programs"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Programs</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "programs"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.programs}
                </span>
              </button>

              {/* Stock Returns */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "stock_returns" ? "all" : "stock_returns"))}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "stock_returns"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Returns</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "stock_returns"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.stockReturns}
                </span>
              </button>

              {/* System & Admin */}
              <button
                type="button"
                onClick={() => setCategory((prev) => (prev === "admin" ? "all" : "admin"))}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  category === "admin"
                    ? "bg-[#1F4E5A] text-white shadow-xs"
                    : "bg-white text-[#5B7077] border border-[#CFDDE0] hover:bg-[#F4F8F8] hover:text-[#1B2B30]"
                }`}
              >
                <span>Admin &amp; Auth</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    category === "admin"
                      ? "bg-white/20 text-white"
                      : "bg-[#E5EFF1] text-[#5B7077]"
                  }`}
                >
                  {counts.admin}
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
                  Role: {activityRoleLabels[effectiveRoleFilter] || effectiveRoleFilter}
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
                  Date: {activityDateModes.find((m) => m.value === dateMode)?.label || dateMode}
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
                      label="Action Type"
                      value={category}
                      onChange={setCategory}
                      options={allowedCategories}
                    />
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
                      label="Date Range"
                      value={dateMode}
                      onChange={setDateMode}
                      options={activityDateModes}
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
                        label="Action Type"
                        value={category}
                        onChange={setCategory}
                        options={allowedCategories}
                      />
                    </div>
                    <div className="w-full sm:w-48">
                      <AuditSelectField
                        compact
                        label="Date Range"
                        value={dateMode}
                        onChange={setDateMode}
                        options={activityDateModes}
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

        {/* Activity List Section */}
        <div className="min-w-0">
          <AuditListPanel
            label={panelLabel}
            count={paginatedLogs.length}
            isLoading={isLoading}
            emptyTitle="No activity logs match this view"
            emptyDescription="Try another action category, facility, role, keyword, or date range."
            footer={
              !isLoading && totalCount > 0 ? (
                <PaginationControls
                  currentPage={currentPage}
                  itemLabel="activity logs"
                  onPageChange={setCurrentPage}
                  pageSize={pageSize}
                  totalCount={totalCount}
                  totalPages={totalPages}
                />
              ) : null
            }
          >
            <AuditTimeline>
              {groupedLogs.map((group) => (
                <AuditDateGroup key={group.label} label={group.label}>
                  {group.items.map((log) => (
                    <ActivityLogCard
                      key={log.id}
                      log={log}
                      requests={requests}
                      facilities={facilities}
                      patients={patients}
                      onSelect={setSelectedLog}
                    />
                  ))}
                </AuditDateGroup>
              ))}
            </AuditTimeline>
          </AuditListPanel>
        </div>
      </div>

      {/* Full View Activity Log Modal */}
      {selectedLog && (
        <ActivityDetailModal
          log={selectedLog}
          requests={requests}
          facilities={facilities}
          patients={patients}
          onClose={() => setSelectedLog(null)}
        />
      )}
    </AdminShell>
  );
}

function ActivityLogCard({
  log,
  requests = [],
  facilities = [],
  patients = [],
  onSelect,
}) {
  const tone = getLogTone(log.module);

  const enriched = useMemo(() => {
    return enrichActivityDetails(log, { requests, facilities, patients });
  }, [log, requests, facilities, patients]);

  // Clean highlight summary for initial timeline display
  const highlightSummary = useMemo(() => {
    if (enriched.requestNumber && enriched.facilityName) {
      if (log.action === "Paper Request Encoded") {
        return `Encoded paper request ${enriched.requestNumber} for ${enriched.facilityName}`;
      }
      if (log.action.toLowerCase().includes("approved")) {
        return `Approved request ${enriched.requestNumber} for ${enriched.facilityName}`;
      }
      if (log.action.toLowerCase().includes("rejected")) {
        return `Rejected request ${enriched.requestNumber} for ${enriched.facilityName}`;
      }
      if (log.action.toLowerCase().includes("released")) {
        return `Released request ${enriched.requestNumber} for ${enriched.facilityName}`;
      }
      return `Request ${enriched.requestNumber} for ${enriched.facilityName}`;
    }
    return enriched.text || log.details;
  }, [enriched, log.action, log.details]);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(log)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(log);
        }
      }}
      className="group block text-left outline-none cursor-pointer rounded-xl transition-all"
    >
      <AuditEventShell tone={tone}>
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
          <AuditIcon tone={tone}>
            <ActivityIcon />
          </AuditIcon>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 break-words text-sm font-black text-[#0d1117] transition-colors group-hover:text-emerald-700 [overflow-wrap:anywhere]">
                    {log.action}
                  </h3>
                  <AuditBadge tone={tone}>{log.module}</AuditBadge>
                  {enriched.requestNumber && (
                    <span className="font-mono text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 rounded">
                      {enriched.requestNumber}
                    </span>
                  )}
                  {enriched.items && enriched.items.length > 0 && (
                    <span className="text-[11px] font-semibold text-neutral-500 bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded">
                      {enriched.items.length} {enriched.items.length === 1 ? "medicine" : "medicines"}
                    </span>
                  )}
                </div>

                {/* Clean, uncluttered highlight sentence */}
                <p className="mt-1 min-w-0 break-words text-sm leading-6 text-[#42474e] [overflow-wrap:anywhere]">
                  {highlightSummary}
                </p>
              </div>

              <div className="shrink-0 text-left lg:text-right">
                <p className="text-xs font-black text-[#0d1117]">
                  {getRelativeTime(log.created_at)}
                </p>
                <p className="mt-1 text-[11px] font-semibold text-neutral-400">
                  {formatDateTime(new Date(log.created_at))}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-neutral-400 transition-colors group-hover:text-emerald-600">
                  <span>View full details</span>
                  <ChevronRightIcon className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </div>

            <AuditMetaRow
              items={[
                getFullName(log.user),
                getActivityRoleLabel(log.user?.role),
                log.user?.facility?.facility_name || "City Health Office",
              ]}
            />
          </div>
        </div>
      </AuditEventShell>
    </div>
  );
}

function ActivityDetailModal({
  log,
  requests = [],
  facilities = [],
  patients = [],
  onClose,
}) {
  const [copied, setCopied] = useState(false);
  const tone = getLogTone(log?.module);

  const enriched = useMemo(() => {
    if (!log) return {};
    return enrichActivityDetails(log, { requests, facilities, patients });
  }, [log, requests, facilities, patients]);

  const displayId = useMemo(() => {
    if (enriched.requestNumber) return enriched.requestNumber;
    const isTransfer =
      log?.module === "Stock Transfer" ||
      log?.module === "Transfer" ||
      (log?.action && log.action.toLowerCase().includes("transfer"));
    const trCodeMatch = (log?.details || "").match(/#TR-([A-Za-z0-9-]+)/i);
    if (trCodeMatch && trCodeMatch[0]) {
      return trCodeMatch[0].toUpperCase();
    }
    const txMatch = (log?.details || "").match(/transaction\s+([A-Za-z0-9-]+)/i);
    if (txMatch && txMatch[1]) {
      const code = txMatch[1].trim();
      return code.length > 12
        ? isTransfer
          ? `#TR-${code.slice(0, 8).toUpperCase()}`
          : `#ID-${code.slice(0, 8).toUpperCase()}`
        : code;
    }
    const trMatch = (log?.details || "").match(/(#[A-Za-z0-9_-]+)/);
    if (trMatch && trMatch[1]) {
      return trMatch[1].trim();
    }
    if (enriched.fullUuid) {
      return isTransfer
        ? `#TR-${enriched.fullUuid.slice(0, 8).toUpperCase()}`
        : `#ID-${enriched.fullUuid.slice(0, 8).toUpperCase()}`;
    }
    return null;
  }, [enriched, log]);

  if (!log) return null;

  const isTransferOrRequest =
    log?.module === "Medicine Request" ||
    log?.module === "Stock Transfer" ||
    log?.module === "Transfer" ||
    (log?.action &&
      (log.action.toLowerCase().includes("request") ||
        log.action.toLowerCase().includes("transfer")));

  const handleCopyId = (e) => {
    e?.stopPropagation();
    if (displayId && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(displayId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <ModalShell labelledBy="activity-detail-title" onClose={onClose} panelClassName="max-w-2xl">
      <div className="w-full rounded-2xl border border-neutral-200 bg-white shadow-2xl overflow-hidden text-left">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 bg-neutral-50/70">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-100/70 text-emerald-800 shrink-0">
              <ActivityIcon />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="activity-detail-title" className="text-base font-black text-[#0d1117]">
                  {log.action}
                </h3>
                <AuditBadge tone={tone}>{log.module}</AuditBadge>
              </div>
              <p className="text-xs font-semibold text-neutral-500">
                {formatDateTime(new Date(log.created_at))} • {getRelativeTime(log.created_at)}
              </p>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Prominent ID Banner without raw UUID */}
          {displayId && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="min-w-0">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-800">
                  Transaction / Reference ID
                </span>
                <div className="mt-1 flex items-center gap-2">
                  <span className="font-mono text-base font-black text-emerald-950">
                    {displayId}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyId}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-black text-emerald-900 shadow-xs hover:bg-emerald-100 transition cursor-pointer shrink-0"
              >
                {copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-600" /> : <CopyIcon className="h-3.5 w-3.5 text-emerald-700" />}
                {copied ? "Copied ID!" : "Copy ID"}
              </button>
            </div>
          )}

          {/* Event Details Narrative Callout */}
          <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
            <h4 className="text-xs font-black uppercase tracking-wider text-neutral-400">
              Event Details
            </h4>
            <p className="mt-1 text-sm font-medium leading-relaxed text-[#0d1117] break-words">
              {enriched.text || log.details}
            </p>
          </div>

          {/* Overview Grid */}
          <div className="grid gap-3 sm:grid-cols-2">
            {/* Facility */}
            <div className="rounded-xl border border-neutral-200 p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-400">
                <FacilityIcon className="h-3.5 w-3.5 text-neutral-500" />
                <span>{isTransferOrRequest ? "Destination Facility" : "Facility"}</span>
              </div>
              <p className="text-sm font-black text-[#0d1117]">
                {(isTransferOrRequest && enriched.facilityName) ||
                  log.user?.facility?.facility_name ||
                  "City Health Office"}
              </p>
            </div>

            {/* Performed By */}
            <div className="rounded-xl border border-neutral-200 p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-400">
                <UserIcon className="h-3.5 w-3.5 text-neutral-500" />
                <span>Performed By</span>
              </div>
              <p className="text-sm font-black text-[#0d1117]">
                {getFullName(log.user)}
              </p>
              <p className="text-xs text-neutral-500 font-medium">
                {getActivityRoleLabel(log.user?.role)} • {log.user?.facility?.facility_name || "City Health Office"}
              </p>
            </div>

            {/* Requester if present */}
            {enriched.requesterName && (
              <div className="rounded-xl border border-neutral-200 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-400">
                  <UserIcon className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Requested By</span>
                </div>
                <p className="text-sm font-black text-[#0d1117]">
                  {enriched.requesterName}
                </p>
              </div>
            )}

            {/* Patient if present */}
            {enriched.patient && (
              <div className="rounded-xl border border-neutral-200 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-400">
                  <UserIcon className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Patient</span>
                </div>
                <p className="text-sm font-black text-[#0d1117]">
                  {`${enriched.patient.first_name || ""} ${enriched.patient.last_name || ""}`.trim()}
                </p>
                {enriched.patient.patient_code && (
                  <p className="text-xs font-mono text-neutral-500 font-semibold">
                    {enriched.patient.patient_code}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Requested / Released Medicines Breakdown Table */}
          {enriched.items && enriched.items.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-neutral-400">
                {enriched.isReleaseEvent ? "Released Medicines" : "Requested Medicines"} ({enriched.items.length})
              </h4>
              <div className="rounded-xl border border-neutral-200 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Medicine</th>
                      <th className="px-4 py-2.5">Dosage / Form</th>
                      <th className="px-4 py-2.5 text-right">
                        {enriched.isReleaseEvent ? "Release Quantity" : "Quantity"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {enriched.items.map((item, idx) => {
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

        {/* Modal Footer */}
        <div className="flex items-center justify-end border-t border-[#CFDDE0] px-6 py-3.5 bg-[#F9FBFB]">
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

function CopyIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <rect height="13" rx="2" ry="2" width="13" x="9" y="9" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" viewBox="0 0 24 24">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function FacilityIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M3 21h18M9 8h1M9 12h1M9 16h1M14 8h1M14 12h1M14 16h1M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16" />
    </svg>
  );
}

function UserIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}
