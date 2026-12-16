import ModalShell from "../../../components/ModalShell";
import {
  formatFacilityLabel,
  getDisplayEmail,
  getDisplayPhone,
  getFullName,
  getRoleLabel,
  getStatusChangeConfirmationMeta,
} from "@shared/utils/userManagementUtils";
import { UserStatusBadge } from "../components/UserManagementBadges";
import { AlertIcon, BanIcon, CheckIcon } from "../components/UserManagementIcons";

export default function UserStatusConfirmModal({
  error,
  facilities = [],
  formValues,
  isSaving,
  onCancel,
  onConfirm,
  user,
}) {
  if (!user) {
    return null;
  }

  const meta = getStatusChangeConfirmationMeta(formValues.status);
  const fullName = getFullName(user);
  const contact = getDisplayEmail(user) || getDisplayPhone(user) || "No login contact";

  const roleChanged = formValues.role !== user.role;
  const facilityChanged =
    String(formValues.facility_id || "") !== String(user.facility_id || "");

  const nextFacilityObj =
    facilities.find((f) => String(f.id) === String(formValues.facility_id)) || null;

  const iconStyles = {
    danger: {
      wrapper: "bg-[#faedf0] text-[#D9826B]",
      button: "bg-[#D9826B] hover:brightness-105 text-white shadow-xs",
      icon: <BanIcon className="h-5 w-5" />,
    },
    emerald: {
      wrapper: "bg-[#E2F3EC] text-[#226048]",
      button: "btn-primary text-white shadow-xs",
      icon: <CheckIcon className="h-5 w-5" />,
    },
    amber: {
      wrapper: "bg-[#FEF6E7] text-[#9A6700]",
      button: "bg-[#D99B26] hover:brightness-105 text-white shadow-xs",
      icon: <AlertIcon className="h-5 w-5" />,
    },
  }[meta.tone];

  return (
    <ModalShell
      labelledBy="user-status-confirm-title"
      onClose={isSaving ? () => {} : onCancel}
      overlayClassName="bg-slate-950/40 backdrop-blur-sm"
      panelClassName="max-w-md"
    >
      <div className="w-full overflow-hidden rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-2xl shadow-neutral-950/25">
        <div className="flex items-start gap-3.5 border-b border-[#CFDDE0] bg-[#E5EFF1]/60 px-5 py-4">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconStyles.wrapper}`}
          >
            {iconStyles.icon}
          </span>
          <div className="min-w-0">
            <h3
              id="user-status-confirm-title"
              className="text-lg font-black text-[#1B2B30]"
            >
              {meta.title}
            </h3>
            <p className="mt-0.5 truncate text-xs font-semibold text-[#5B7077]">
              {fullName} · {contact}
            </p>
          </div>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="rounded-xl border border-[#CFDDE0] bg-white p-3.5">
            <p className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
              Status Transition
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <UserStatusBadge status={user.status} />
              <span className="text-xs font-black text-[#5B7077]" aria-hidden="true">
                →
              </span>
              <UserStatusBadge status={formValues.status} />
            </div>

            {(roleChanged || facilityChanged) && (
              <div className="mt-3 space-y-1 border-t border-[#CFDDE0]/70 pt-2.5 text-xs text-[#5B7077]">
                {roleChanged && (
                  <p>
                    <span className="font-bold text-[#1B2B30]">Role:</span>{" "}
                    {getRoleLabel(user.role)} → {getRoleLabel(formValues.role)}
                  </p>
                )}
                {facilityChanged && (
                  <p>
                    <span className="font-bold text-[#1B2B30]">Facility:</span>{" "}
                    {nextFacilityObj ? formatFacilityLabel(nextFacilityObj) : "No facility"}
                  </p>
                )}
              </div>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[#5B7077]">{meta.description}</p>

          {error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex justify-end gap-3 border-t border-[#CFDDE0] bg-[#F9FBFB] px-5 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="btn-secondary h-10 px-5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSaving}
            className={`inline-flex h-10 items-center justify-center rounded-lg px-5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${iconStyles.button}`}
          >
            {isSaving ? "Saving..." : meta.confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

