import { Building2, CheckCircle2, Clock } from "lucide-react";

import { formatDate, formatNumber } from "@shared/utils/inventoryUtils";

export default function StockReturnConfirmDialog({
  returnId = "",
  summary,
  isBhw = false,
  onDone,
}) {
  if (!summary) return null;

  return (
    <div className="flex max-h-[90vh] w-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-start gap-3.5 border-b border-[#CFDDE0] bg-[#E2F3EC]/70 px-5 py-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
          <CheckCircle2 className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="stock-return-confirm-title"
              className="text-lg font-black leading-tight text-[#0d1117]"
            >
              Stock Return Added
            </h3>
            {returnId && (
              <span className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 font-mono text-[11px] font-black text-emerald-800">
                {returnId}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs font-semibold text-[#226048]">
            {isBhw
              ? "Successfully submitted to CHO under Pending Confirmation."
              : "Successfully recorded under Pending Confirmation."}
          </p>
        </div>
      </div>

      {/* Body */}
      <div className="prds-modal-scrollbar space-y-3.5 overflow-y-auto px-5 py-4">
        {/* Status Banner */}
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-amber-900">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            {isBhw
              ? "This stock return is now under Pending Confirmation and awaiting City Health Office verification."
              : "This stock return is now under Pending Confirmation. Open it from Pending Confirmation to set the confirmation date and click Confirm Return."}
          </p>
        </div>

        {/* Facility & Reason Card */}
        <div className="space-y-2 rounded-xl border border-[#CFDDE0] bg-white p-3.5 text-xs">
          <div className="flex items-start justify-between gap-3">
            <span className="font-bold text-[#5B7077]">Returning Facility</span>
            <span className="inline-flex items-center gap-1.5 text-right font-black text-[#0d1117]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              {summary.facilityName}
            </span>
          </div>
          <div className="flex items-start justify-between gap-3 border-t border-neutral-100 pt-2">
            <span className="shrink-0 font-bold text-[#5B7077]">Return Reason</span>
            <span className="text-right font-semibold text-[#0d1117] break-words">
              {summary.reason}
            </span>
          </div>
        </div>

        {/* Itemized Return Summary */}
        <div className="overflow-hidden rounded-xl border border-[#CFDDE0] bg-white">
          <div className="flex items-center justify-between border-b border-[#CFDDE0]/80 bg-[#E5EFF1]/45 px-3.5 py-2 text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
            <span>
              Returned Items ({summary.itemCount}{" "}
              {summary.itemCount === 1 ? "medicine" : "medicines"})
            </span>
            <span className="text-[#0d1117] normal-case">
              Total Units: {formatNumber(summary.totalUnits)}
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
                    {item.medicineName}
                    {item.dosage ? (
                      <span className="ml-1.5 font-semibold text-[#5B7077]">
                        ({item.dosage})
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[11px] font-medium text-[#5B7077]">
                    {item.brandName} · Lot{" "}
                    <span className="font-mono font-bold text-neutral-700">
                      {item.lotNo}
                    </span>
                    {" · "}Exp:{" "}
                    {item.expirationDate ? formatDate(item.expirationDate) : "—"}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-black text-emerald-800 tabular-nums">
                    {formatNumber(item.quantity)} {item.unitOfMeasure}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {!isBhw && (
            <div className="flex items-center justify-between border-t border-[#CFDDE0]/80 bg-neutral-50/70 px-3.5 py-2 text-xs">
              <span className="font-bold text-[#5B7077]">Total Estimated Value</span>
              <span className="font-black text-emerald-800">
                PHP{" "}
                {summary.totalEstimatedCost.toLocaleString("en-PH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Footer — Single Done button (no redundant Cancel/Confirm) */}
      <div className="flex items-center justify-end border-t border-[#CFDDE0] bg-[#F9FBFB] px-5 py-3.5">
        <button
          type="button"
          onClick={onDone}
          className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-105 active:scale-[0.98] cursor-pointer"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Done
        </button>
      </div>
    </div>
  );
}

