import { useMemo } from "react";
import { TrendingUp } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber } from "@shared/utils/dashboardUtils";

export default function ForecastingProjectionChart({
  data = [],
  currentStock = null,
  threshold = null,
  height = 310,
}) {
  const transitionIndex = useMemo(() => {
    // Find index of the last item that has a historical value
    for (let i = data.length - 1; i >= 0; i--) {
      if (data[i]?.historical != null) {
        return data[i]?.month;
      }
    }
    return null;
  }, [data]);

  const maxVal = useMemo(() => {
    let max = 0;
    data.forEach((d) => {
      if (d.historical != null) max = Math.max(max, d.historical);
      if (d.projected != null) max = Math.max(max, d.projected);
    });
    return max;
  }, [data]);

  const monthLabelByKey = useMemo(() => {
    const map = new Map();
    const formatter = new Intl.DateTimeFormat("en-US", { month: "short" });
    data.forEach((d) => {
      if (!d?.month || !d?.monthKey) return;
      const match = /^(\d{4})-(\d{2})$/.exec(String(d.monthKey));
      if (match) {
        const parsed = new Date(parseInt(match[1], 10), parseInt(match[2], 10) - 1, 1);
        if (!Number.isNaN(parsed.getTime())) {
          map.set(d.month, formatter.format(parsed));
        }
      }
    });
    return map;
  }, [data]);

  // Formatter for month tick marks so pharmacists see real calendar months
  const formatMonthTick = (val) => {
    if (!val) return "";
    if (monthLabelByKey.has(val)) {
      return monthLabelByKey.get(val);
    }
    if (typeof val === "string" && val.startsWith("+")) {
      const offset = parseInt(val.replace(/[^\d]/g, ""), 10);
      if (!Number.isNaN(offset)) {
        const now = new Date();
        const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
        return d.toLocaleDateString("en-US", { month: "short" });
      }
    }
    return val;
  };
  const showStockLine = currentStock != null && currentStock > 0 && (maxVal === 0 || currentStock <= Math.max(maxVal * 2.5, 100));
  const showThresholdLine = threshold != null && threshold > 0 && (maxVal === 0 || threshold <= Math.max(maxVal * 2.5, 100));

  if (!data || data.length === 0) {
    return (
      <div className="flex h-72 w-full flex-col items-center justify-center rounded-xl bg-slate-50/70 p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
          <TrendingUp className="h-6 w-6" />
        </div>
        <p className="mt-3 text-sm font-bold text-slate-700">No dispensing history</p>
        <p className="mt-1 max-w-sm text-xs font-medium text-slate-400">
          At least 1 month of dispensing is needed to forecast demand.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 24, right: 30, left: 0, bottom: 8 }}
          >
            <defs>
              <linearGradient id="pastDispensedGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#1F4E5A" stopOpacity={0.25} />
                <stop offset="95%" stopColor="#1F4E5A" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="predictionBandGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#dc8939" stopOpacity={0.18} />
                <stop offset="95%" stopColor="#dc8939" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#f1f5f9" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="month"
              stroke="#94a3b8"
              tick={{ fontSize: 11, fill: "#64748b", fontWeight: 600 }}
              tickLine={false}
              axisLine={{ stroke: "#e2e8f0" }}
              tickFormatter={formatMonthTick}
            />
            <YAxis
              stroke="#94a3b8"
              tick={{ fontSize: 11, fill: "#64748b", fontWeight: 600 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => formatNumber(v)}
              width={46}
            />
            <Tooltip
              content={
                <CustomProjectionTooltip
                  currentStock={currentStock}
                  threshold={threshold}
                  formatMonthTick={formatMonthTick}
                />
              }
            />

            {/* Vertical Forecast boundary */}
            {transitionIndex && (
              <ReferenceLine
                x={transitionIndex}
                stroke="#cbd5e1"
                strokeDasharray="4 4"
                strokeWidth={1.5}
                label={{
                  value: "Forecast →",
                  fill: "#64748b",
                  fontSize: 10,
                  fontWeight: 700,
                  position: "insideTopLeft",
                  dy: -16,
                }}
              />
            )}

            {/* Horizontal Current Stock reference line */}
            {showStockLine && (
              <ReferenceLine
                y={currentStock}
                ifOverflow="extendDomain"
                stroke="#64748b"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: `Current Stock (${formatNumber(currentStock)})`,
                  fill: "#475569",
                  fontSize: 10,
                  fontWeight: 700,
                  position: "insideTopRight",
                }}
              />
            )}

            {/* Horizontal Min. Stock reference line */}
            {showThresholdLine && (
              <ReferenceLine
                y={threshold}
                ifOverflow="extendDomain"
                stroke="#D9826B"
                strokeDasharray="3 3"
                strokeWidth={1.5}
                label={{
                  value: `Min. Stock (${formatNumber(threshold)})`,
                  fill: "#D9826B",
                  fontSize: 10,
                  fontWeight: 700,
                  position: "insideBottomRight",
                }}
              />
            )}

            {/* Prediction Interval / Uncertainty Cone */}
            <Area
              type="monotone"
              dataKey="confidenceBand"
              fill="url(#predictionBandGradient)"
              stroke="#dc8939"
              strokeWidth={1}
              strokeDasharray="2 2"
              strokeOpacity={0.35}
              connectNulls={false}
              dot={false}
              activeDot={false}
              name="Range"
            />

            {/* Past Dispensed: Filled area with solid Clinical Teal border */}
            <Area
              type="monotone"
              dataKey="historical"
              fill="url(#pastDispensedGradient)"
              stroke="#1F4E5A"
              strokeWidth={2.5}
              dot={{ r: 3.5, fill: "#1F4E5A", stroke: "#ffffff", strokeWidth: 1.5 }}
              activeDot={{ r: 5, fill: "#1F4E5A" }}
              connectNulls={false}
              name="Actual Used"
            />

            {/* Expected Need: Dashed orange line with prominent circular markers */}
            <Line
              type="monotone"
              dataKey="projected"
              stroke="#dc8939"
              strokeWidth={2.5}
              strokeDasharray="5 4"
              dot={{ r: 4, fill: "#dc8939", stroke: "#ffffff", strokeWidth: 1.5 }}
              activeDot={{ r: 6, fill: "#dc8939" }}
              connectNulls={false}
              name="Expected Need"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Legend below the chart with stock & min. stock numbers */}
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-4 text-xs font-semibold text-[#5B7077]">
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#1F4E5A] ring-2 ring-[#1F4E5A]/20" />
          <span>Actual Used</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#dc8939] ring-2 ring-[#dc8939]/20" />
          <span>Expected Need</span>
        </div>
        {showStockLine && (
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-[#5B7077]" />
            <span className="text-[#1B2B30]">Current Stock ({formatNumber(currentStock)})</span>
          </div>
        )}
        {showThresholdLine && (
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dotted border-[#D9826B]" />
            <span className="text-[#D9826B]">Min. Stock ({formatNumber(threshold)})</span>
          </div>
        )}
      </div>
    </div>
  );
}

function CustomProjectionTooltip({ active, label, payload = [], currentStock, threshold, formatMonthTick }) {
  if (!active || payload.length === 0) {
    return null;
  }

  const historical = payload.find((p) => p.dataKey === "historical")?.value;
  const projected = payload.find((p) => p.dataKey === "projected")?.value;
  const rawDataPoint = payload[0]?.payload || {};
  const isPartialMonth = Boolean(rawDataPoint.isPartialMonth);
  const rawValue = rawDataPoint.rawValue;
  const lowerBound = rawDataPoint.lowerBound;
  const upperBound = rawDataPoint.upperBound;
  const displayMonth = formatMonthTick ? formatMonthTick(label) : label;

  return (
    <div className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] px-3.5 py-2.5 shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-black text-[#1B2B30]">
          {displayMonth} {label !== displayMonth ? `(${label})` : ""}
        </p>
        {isPartialMonth && (
          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
            So far
          </span>
        )}
      </div>
      <div className="mt-1.5 space-y-1 text-xs">
        {historical != null && (
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 font-medium text-[#5B7077]">
              <span className="h-2 w-2 rounded-full bg-[#1F4E5A]" />
              {isPartialMonth ? "Actual Used (so far):" : "Actual Used:"}
            </span>
            <span className="font-bold text-[#1B2B30]">
              {formatNumber(historical)} units
              {isPartialMonth && rawValue != null ? ` (${formatNumber(rawValue)} actual)` : ""}
            </span>
          </div>
        )}
        {projected != null && historical == null && (
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 font-medium text-[#5B7077]">
              <span className="h-2 w-2 rounded-full bg-[#dc8939]" />
              Expected Need:
            </span>
            <span className="font-bold text-[#965315]">{formatNumber(projected)} units</span>
          </div>
        )}
        {lowerBound != null && upperBound != null && (
          <div className="flex items-center justify-between gap-4 text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Range:
            </span>
            <span className="font-semibold text-amber-800">
              {formatNumber(lowerBound)} – {formatNumber(upperBound)} units
            </span>
          </div>
        )}
        {(currentStock != null || threshold != null) && (
          <div className="mt-1.5 space-y-1 border-t border-[#CFDDE0] pt-1.5">
            {currentStock != null && (
              <div className="flex items-center justify-between gap-4 text-[11px]">
                <span className="flex items-center gap-1.5 text-[#5B7077]">
                  <span className="h-0.5 w-2 border-t border-dashed border-[#5B7077]" />
                  Current Stock:
                </span>
                <span className="font-bold text-[#1B2B30]">{formatNumber(currentStock)} units</span>
              </div>
            )}
            {threshold != null && (
              <div className="flex items-center justify-between gap-4 text-[11px]">
                <span className="flex items-center gap-1.5 text-[#D9826B]">
                  <span className="h-0.5 w-2 border-t border-dotted border-[#D9826B]" />
                  Min. Stock:
                </span>
                <span className="font-bold text-[#D9826B]">{formatNumber(threshold)} units</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
