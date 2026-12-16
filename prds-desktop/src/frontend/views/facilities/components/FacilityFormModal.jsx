import ModalShell from "../../../components/ModalShell";
import LocationPicker from "../LocationPicker";

const facilityTypes = [
  { value: "CHO", label: "City Health Office" },
  { value: "HEALTH_CENTER", label: "Health Center" },
];

const facilityStatuses = [
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
];

export function FacilityFormModal({
  duplicateCheck = null,
  editingFacility,
  formValues,
  error,
  isSaving,
  onClose,
  onChange,
  onPinChange,
  onSubmit,
}) {
  const matchedByField = duplicateCheck?.matchedByField || {};
  const hasDuplicateConflict = Boolean(duplicateCheck?.hasDuplicate);
  const nameDuplicate = Boolean(matchedByField.facility_name);
  const codeDuplicate = Boolean(matchedByField.facility_code);
  const addressDuplicate = Boolean(matchedByField.address);
  const coordinateDuplicate = Boolean(matchedByField.coordinates);

  return (
    <ModalShell
      labelledBy="facility-form-modal-title"
      onClose={onClose}
      overlayClassName="bg-slate-950/40 backdrop-blur-sm"
    >
      <form
        onSubmit={onSubmit}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-[#CFDDE0] px-6 py-5">
          <div>
            <h3 id="facility-form-modal-title" className="text-xl font-bold text-[#1B2B30]">
              {editingFacility ? "Edit Facility" : "Add Facility"}
            </h3>
            <p className="text-sm font-medium text-[#5B7077]">
              Fill in the required details and locate the facility on the map.
            </p>
          </div>
        </div>

        <div className="prds-modal-scrollbar flex-1 overflow-y-auto bg-[#F4F8F8] px-6 py-5">
          {hasDuplicateConflict && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertTriangleIcon />
              <div>
                <p className="font-black text-red-900">Facility Already Exists</p>
                <p className="mt-0.5 font-semibold leading-relaxed">
                  {duplicateCheck.duplicateMessage}
                </p>
              </div>
            </div>
          )}

          {error && error !== duplicateCheck?.duplicateMessage && (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error}
            </p>
          )}

          <section className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-4 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1F4E5A]">
              Facility Information
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field
                label="Facility Name"
                name="facility_name"
                value={formValues.facility_name}
                onChange={onChange}
                hasError={nameDuplicate}
                required
              />
              <Field
                label="Facility Code"
                name="facility_code"
                value={formValues.facility_code}
                onChange={onChange}
                hasError={codeDuplicate}
                required
              />
              <SelectField
                label="Facility Type"
                name="facility_type"
                value={formValues.facility_type}
                onChange={onChange}
                options={facilityTypes}
              />
              <SelectField
                label="Status"
                name="status"
                value={formValues.status}
                onChange={onChange}
                options={facilityStatuses}
              />
            </div>

            <label className="mt-4 grid gap-2 text-xs font-bold uppercase tracking-wide text-[#5B7077]">
              Address
              <textarea
                name="address"
                value={formValues.address}
                onChange={onChange}
                rows="4"
                required
                className={`resize-none rounded-lg border bg-[#F9FBFB] px-3 py-3 text-sm font-semibold normal-case tracking-normal text-[#1B2B30] outline-none transition focus:ring-2 ${
                  addressDuplicate
                    ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                    : "border-[#CFDDE0] focus:border-[#1F4E5A] focus:ring-[#1F4E5A]/20"
                }`}
              />
            </label>
          </section>

          <div
            className={`mt-4 rounded-xl border bg-[#F9FBFB] p-4 shadow-xs ${
              coordinateDuplicate ? "border-red-400" : "border-[#CFDDE0]"
            }`}
          >
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-[#1F4E5A]">
              Map Location (Optional)
            </p>
            <LocationPicker
              value={
                formValues.latitude != null && formValues.longitude != null
                  ? {
                      latitude: formValues.latitude,
                      longitude: formValues.longitude,
                    }
                  : null
              }
              label={formValues.facility_name || null}
              onChange={onPinChange}
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-[#CFDDE0] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-lg bg-[#E5EFF1] px-6 text-sm font-bold text-[#1B2B30] hover:bg-[#CFDDE0] transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving || hasDuplicateConflict}
            className="h-10 rounded-lg bg-linear-to-r from-[#1F4E5A] to-[#286575] hover:brightness-105 active:scale-[0.99] border border-[#1F4E5A] px-6 text-sm font-bold text-white shadow-xs transition-all disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? "Saving..." : "Save Facility"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function Field({ label, hasError = false, ...props }) {
  return (
    <label className="grid gap-2 text-xs font-bold uppercase tracking-wide text-[#5B7077]">
      {label}
      <input
        {...props}
        className={`h-10 rounded-lg border bg-[#F9FBFB] px-3 text-sm font-semibold normal-case tracking-normal text-[#1B2B30] outline-none transition focus:ring-2 ${
          hasError
            ? "border-red-400 focus:border-red-500 focus:ring-red-200"
            : "border-[#CFDDE0] focus:border-[#1F4E5A] focus:ring-[#1F4E5A]/20"
        }`}
      />
    </label>
  );
}

function SelectField({ label, options, ...props }) {
  return (
    <label className="grid gap-2 text-xs font-bold uppercase tracking-wide text-[#5B7077]">
      {label}
      <select
        {...props}
        className="h-10 rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] px-3 text-sm font-semibold normal-case tracking-normal text-[#1B2B30] outline-none transition focus:border-[#1F4E5A] focus:ring-2 focus:ring-[#1F4E5A]/20"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function AlertTriangleIcon() {
  return (
    <svg
      className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}
