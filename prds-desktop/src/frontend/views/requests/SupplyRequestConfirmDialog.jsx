import { AlertTriangle, Building2, CheckCircle2, Package } from "lucide-react";

export default function SupplyRequestConfirmDialog({
  summary,
  isSaving = false,
  error = "",
  onCancel,
  onConfirm,
}) {
  if (!summary) return null;

  return (
    <div className="flex max-h-[90vh] w-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-start gap-3.5 border-b border-[#CFDDE0] bg-[#E5EFF1]/60 px-5 py-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <Package className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3
            id="supply-request-confirm-title"
            className="text-lg font-black leading-tight text-[#0d1117]"
          >
            Confirm Supply Request
          </h3>
          <p className="mt-0.5 text-xs font-semibold text-[#5B7077]">
            Please review requested medicines and quantities before submitting to CHO.
          </p>
        </div>
      </div>

      {/* Body */}
      <div className="prds-modal-scrollbar space-y-3.5 overflow-y-auto px-5 py-4">
        {/* Facility & Notes Card */}
        <div className="space-y-2 rounded-xl border border-[#CFDDE0] bg-white p-3.5 text-xs">
          <div className="flex items-start justify-between gap-3">
            <span className="font-bold text-[#5B7077]">Requesting Facility</span>
            <span className="inline-flex items-center gap-1.5 text-right font-black text-[#0d1117]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              {summary.facilityName}
            </span>
          </div>
          {summary.remarks ? (
            <div className="flex items-start justify-between gap-3 border-t border-neutral-100 pt-2">
              <span className="shrink-0 font-bold text-[#5B7077]">Reason / Notes</span>
              <span className="text-right font-semibold text-[#0d1117] break-words">
                {summary.remarks}
              </span>
            </div>
          ) : null}
        </div>

        {/* Requested Medicines Breakdown */}
        <div className="overflow-hidden rounded-xl border border-[#CFDDE0] bg-white">
          <div className="flex items-center justify-between border-b border-[#CFDDE0]/80 bg-[#E5EFF1]/45 px-3.5 py-2 text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
            <span>
              Requested Medicines ({summary.itemCount}{" "}
              {summary.itemCount === 1 ? "item" : "items"})
            </span>
            <span className="text-[#0d1117] normal-case">
              Total Units: {summary.totalUnits.toLocaleString()}
            </span>
          </div>

          <div className="divide-y divide-neutral-100">
            {summary.lineItems.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-black text-[#0d1117]">
                    {item.genericName}
                    {item.dosage ? (
                      <span className="ml-1.5 font-semibold text-[#5B7077]">
                        ({item.dosage})
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[11px] font-medium text-[#5B7077]">
                    {item.brandName ? `${item.brandName} · ` : ""}
                    {item.choAvailable.toLocaleString()} available in CHO stock
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-black text-emerald-800 tabular-nums">
                    {item.quantity.toLocaleString()} {item.unitOfMeasure}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Submission Notice */}
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            Once submitted, this supply request will be sent to the City Health Office for review
            and stock allocation.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <p className="flex-1">{error}</p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2.5 border-t border-[#CFDDE0] bg-[#F9FBFB] px-5 py-3.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSaving}
          className="rounded-lg border border-neutral-200 bg-white px-4 py-2 text-xs font-bold text-neutral-700 transition hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          {isSaving ? (
            <>
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              Submitting...
            </>
          ) : (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Confirm &amp; Submit
            </>
          )}
        </button>
      </div>
    </div>
  );
}

