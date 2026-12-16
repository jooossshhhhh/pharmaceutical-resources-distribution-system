import { useEffect, useMemo, useState } from "react";
import { BellRing, UserCheck } from "lucide-react";

import AdminShell from "../../components/layout/AdminShell";
import { useAuth } from "../../context/useAuth";
import { logoutUser } from "@backend/services/auth/authService";
import { usePaginatedRows } from "../../hooks/usePaginatedRows";
import { useDomainRefresh } from "../../hooks/useDomainRefresh";
import { PRDS_DOMAINS } from "@shared/utils/dataRefreshBus";
import AccountsView from "./accounts/AccountsView";
import ManageAccountModal from "./accounts/ManageAccountModal";
import UserStatusConfirmModal from "./accounts/UserStatusConfirmModal";
import UserManagementToolbar from "./components/UserManagementToolbar";
import UserSummaryCards from "./components/UserSummaryCards";
import {
  buildUserSummary,
  filterUsers,
  formatDateTime,
  hasUserStatusChanged,
  validateUserApprovalFields,
} from "@shared/utils/userManagementUtils";
import {
  getUserManagementData,
  updateManagedUser,
} from "@backend/services/userManagementService";
import { getSnapshot, STORAGE_KEYS } from "@backend/database/snapshotStore";
import { getNotificationData } from "@backend/services/notificationService";
import { supabase } from "@backend/client/supabase";

const USER_ROLE_LABELS = {
  PHARMA_II: "Pharmacist II",
  PHARMA_I: "Pharmacist I",
  BHW: "Barangay Health Worker",
};

const emptyForm = {
  facility_id: "",
  role: "BHW",
  status: "PENDING",
};

export default function UserManagementModule() {
  const { profile } = useAuth();
  const [users, setUsers] = useState(() => getSnapshot(STORAGE_KEYS.USERS, []));
  const [facilities, setFacilities] = useState(() => getSnapshot(STORAGE_KEYS.FACILITIES, []));
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [facilityFilter, setFacilityFilter] = useState("ALL");
  const [isLoading, setIsLoading] = useState(() => getSnapshot(STORAGE_KEYS.USERS, []).length === 0);
  const [isSaving, setIsSaving] = useState(false);
  const [userError, setUserError] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const [formValues, setFormValues] = useState(emptyForm);
  const [isStatusConfirmOpen, setIsStatusConfirmOpen] = useState(false);

  const today = useMemo(() => formatDateTime(new Date()), []);

  const visibleUsers = useMemo(() => {
    return users.filter((user) => user.id !== profile?.id);
  }, [profile?.id, users]);

  const summary = useMemo(() => {
    return buildUserSummary(visibleUsers);
  }, [visibleUsers]);

  const pendingUsers = useMemo(() => {
    return visibleUsers.filter((user) => user.status === "PENDING");
  }, [visibleUsers]);

  const hasActiveFilters = useMemo(() => {
    return (
      searchTerm.trim() !== "" ||
      statusFilter !== "ALL" ||
      roleFilter !== "ALL" ||
      facilityFilter !== "ALL"
    );
  }, [facilityFilter, roleFilter, searchTerm, statusFilter]);

  const handleResetFilters = () => {
    setSearchTerm("");
    setStatusFilter("ALL");
    setRoleFilter("ALL");
    setFacilityFilter("ALL");
  };

  const filteredUsers = useMemo(() => {
    return filterUsers(visibleUsers, {
      facilityFilter,
      roleFilter,
      searchTerm,
      statusFilter,
    });
  }, [facilityFilter, roleFilter, searchTerm, statusFilter, visibleUsers]);

  const {
    currentPage,
    paginatedRows: paginatedUsers,
    pageSize,
    setCurrentPage,
    totalCount,
    totalPages,
  } = usePaginatedRows(filteredUsers);

  const loadUsers = async () => {
    const cachedUsers = getSnapshot(STORAGE_KEYS.USERS, []);
    if (cachedUsers.length === 0) {
      setIsLoading(true);
    }
    setUserError("");

    try {
      const data = await getUserManagementData();
      if (data.users && (data.users.length > 0 || cachedUsers.length === 0)) {
        setUsers(data.users);
      }
      if (data.facilities && data.facilities.length > 0) {
        setFacilities(data.facilities);
      }
    } catch (error) {
      if (cachedUsers.length === 0) {
        setUserError(error.message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 0);

    // Subscribe to real-time changes on profiles table for smooth multi-user concurrency
    const channel = supabase
      .channel("realtime-user-management")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        () => {
          loadUsers();
          getNotificationData().catch(() => {});
        }
      )
      .subscribe();

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);

  useDomainRefresh([PRDS_DOMAINS.USERS, PRDS_DOMAINS.FACILITIES], () => {
    loadUsers();
    getNotificationData().catch(() => {});
  });

  const selectStatus = (nextStatus) => {
    setStatusFilter(nextStatus);
  };

  const openUserModal = (user) => {
    setSelectedUser(user);
    setFormValues({
      facility_id: user.facility_id || "",
      role: user.role,
      status: user.status,
    });
    setIsStatusConfirmOpen(false);
    setUserError("");
  };

  const closeUserModal = () => {
    if (isSaving) {
      return;
    }

    setIsStatusConfirmOpen(false);
    setSelectedUser(null);
    setFormValues(emptyForm);
  };

  const handleRequestSaveUser = () => {
    if (!selectedUser || isSaving) {
      return;
    }

    const validation = validateUserApprovalFields(selectedUser, formValues);
    if (!validation.valid) {
      setUserError(validation.error);
      return;
    }

    setUserError("");
    if (hasUserStatusChanged(selectedUser.status, formValues.status)) {
      setIsStatusConfirmOpen(true);
      return;
    }

    updateUser(selectedUser);
  };

  const handleCancelStatusConfirm = () => {
    if (isSaving) {
      return;
    }

    setUserError("");
    setIsStatusConfirmOpen(false);
  };

  const handleFieldChange = (event) => {
    const { name, value } = event.target;
    setFormValues((currentValues) => ({
      ...currentValues,
      [name]: value,
    }));
  };

  const updateUser = async (user, overrides = {}) => {
    if (!user) {
      return;
    }

    setIsSaving(true);
    setUserError("");

    const isModalEditingThisUser = selectedUser?.id === user.id;
    const targetFacilityId =
      overrides.facility_id !== undefined
        ? overrides.facility_id
        : isModalEditingThisUser
          ? formValues.facility_id
          : user.facility_id;
    const targetRole =
      overrides.role !== undefined
        ? overrides.role
        : isModalEditingThisUser
          ? formValues.role
          : user.role;
    const targetStatus =
      overrides.status !== undefined
        ? overrides.status
        : isModalEditingThisUser
          ? formValues.status
          : user.status;

    const payload = {
      facility_id: targetFacilityId || null,
      role: targetRole,
      status: targetStatus,
      updated_at: new Date().toISOString(),
    };

    const validation = validateUserApprovalFields(user, payload);
    if (!validation.valid) {
      setUserError(validation.error);
      setIsSaving(false);
      return;
    }

    if (payload.status === "ACTIVE" && user.status !== "ACTIVE") {
      payload.approved_by = profile?.id || null;
      payload.approved_at = new Date().toISOString();
    }

    const facilityObj = facilities.find((f) => f.id === payload.facility_id) || null;

    // Optimistically update local users state immediately
    setUsers((current) =>
      current.map((u) =>
        u.id === user.id
          ? {
              ...u,
              ...payload,
              facility: facilityObj
                ? { id: facilityObj.id, facility_name: facilityObj.facility_name, facility_code: facilityObj.facility_code }
                : (payload.facility_id ? u.facility : null),
            }
          : u
      )
    );

    try {
      await updateManagedUser({
        adminId: profile?.id,
        payload,
        user,
      });
    } catch (error) {
      setUserError(error.message);
      setIsSaving(false);
      return;
    }

    setIsSaving(false);
    closeUserModal();
    loadUsers();
  };

  const handleQuickApprove = (user) => {
    const validation = validateUserApprovalFields(user, { status: "ACTIVE" });
    if (!validation.valid) {
      openUserModal(user);
      setUserError(validation.error);
      return;
    }
    updateUser(user, { status: "ACTIVE" });
  };

  return (
    <AdminShell currentDateTime={today} profile={profile} onSignOut={logoutUser}>
      <div className="space-y-4">
        {userError && !selectedUser ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {userError}
          </p>
        ) : null}

        {pendingUsers.length > 0 && (
          <div className="rounded-xl border border-amber-300/80 bg-amber-50/90 px-4 py-3.5 shadow-2xs">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-800">
                  <BellRing className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-amber-900">
                    {pendingUsers.length === 1
                      ? "New Account Registration Request"
                      : `${pendingUsers.length} Account Registrations Pending Approval`}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-amber-800">
                    {pendingUsers.length === 1 ? (
                      <>
                        <strong>
                          {`${pendingUsers[0].first_name || ""} ${pendingUsers[0].last_name || ""}`.trim() ||
                            pendingUsers[0].email ||
                            "New applicant"}
                        </strong>{" "}
                        registered as{" "}
                        <strong>
                          {USER_ROLE_LABELS[pendingUsers[0].role] || pendingUsers[0].role || "Staff"}
                        </strong>
                        {pendingUsers[0].facility?.facility_name ? (
                          <>
                            {" "}
                            for <strong>{pendingUsers[0].facility.facility_name}</strong>
                          </>
                        ) : null}
                        . Review their credentials before approving access.
                      </>
                    ) : (
                      <>
                        {pendingUsers
                          .slice(0, 3)
                          .map((u) => `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email || "User")
                          .join(", ")}
                        {pendingUsers.length > 3 ? ` and ${pendingUsers.length - 3} more` : ""} submitted registration
                        details and are awaiting Pharmacist II credential review.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {pendingUsers.length === 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => openUserModal(pendingUsers[0])}
                      className="h-8 rounded-lg border border-amber-300 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100/60 transition cursor-pointer"
                    >
                      Review Credentials
                    </button>
                    {pendingUsers[0].facility_id && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleQuickApprove(pendingUsers[0])}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 text-xs font-bold text-white shadow-2xs hover:bg-amber-700 transition cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Approve Account
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleResetFilters();
                      selectStatus("PENDING");
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 text-xs font-bold text-white shadow-2xs hover:bg-amber-700 transition cursor-pointer"
                  >
                    Review Pending ({pendingUsers.length})
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <UserSummaryCards
          onSelectStatus={selectStatus}
          statusFilter={statusFilter}
          summary={summary}
        />

        <UserManagementToolbar
          facilities={facilities}
          facilityFilter={facilityFilter}
          hasActiveFilters={hasActiveFilters}
          onFacilityFilterChange={setFacilityFilter}
          onResetFilters={handleResetFilters}
          onRoleFilterChange={setRoleFilter}
          onSearchChange={setSearchTerm}
          roleFilter={roleFilter}
          searchTerm={searchTerm}
        />

        <AccountsView
          currentPage={currentPage}
          isLoading={isLoading}
          onPageChange={setCurrentPage}
          onQuickApprove={handleQuickApprove}
          onSelectUser={openUserModal}
          pageSize={pageSize}
          totalCount={totalCount}
          totalPages={totalPages}
          users={paginatedUsers}
        />
      </div>

      {selectedUser && !isStatusConfirmOpen ? (
        <ManageAccountModal
          error={userError}
          facilities={facilities}
          formValues={formValues}
          isSaving={isSaving}
          onChange={handleFieldChange}
          onClose={closeUserModal}
          onSave={handleRequestSaveUser}
          user={selectedUser}
        />
      ) : null}

      {selectedUser && isStatusConfirmOpen ? (
        <UserStatusConfirmModal
          error={userError}
          facilities={facilities}
          formValues={formValues}
          isSaving={isSaving}
          onCancel={handleCancelStatusConfirm}
          onConfirm={() => updateUser(selectedUser)}
          user={selectedUser}
        />
      ) : null}
    </AdminShell>
  );
}
