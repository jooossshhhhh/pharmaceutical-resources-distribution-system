import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Building2,
  Calendar,
  Clock,
  Filter,
  PackageCheck,
  Pill,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";

import { downloadExportFile } from "../../services/downloadManager";
import AdminShell from "../../components/layout/AdminShell";
import { useAuth } from "../../context/useAuth";
import { useDomainRefresh } from "../../hooks/useDomainRefresh";
import { PRDS_DOMAINS } from "@shared/utils/dataRefreshBus";
import { logoutUser } from "@backend/services/auth/authService";
import { supabase } from "@backend/client/supabase";
import { saveSnapshot, getSnapshot, STORAGE_KEYS } from "@backend/database/snapshotStore";
import { isCurrentNetworkOnline } from "@backend/sync/networkStatus";
import { formatUserFacingError } from "@backend/sync/syncUtils";
import { formatDateTime, formatNumber } from "@shared/utils/dashboardUtils";
import {
  buildCategoryForecastRows,
  buildFacilityStockComparison,
  buildForecastAnalytics,
  buildMedicineActionFindings,
  buildMedicineChartSeries,
  buildMedicineTrendRows,
  formatSimpleForecastAction,
  formatSimpleUsageTrend,
  getSimpleStockStatus,
} from "@shared/utils/forecastingUtils";
import { buildForecastPrintTitle } from "@shared/utils/forecastingPrintUtils";
import { parseMedicineCategories } from "@shared/utils/medicineUtils";
import { isChoFacility } from "@shared/utils/facilityUtils";

import ForecastingProjectionChart from "./components/charts/ForecastingProjectionChart";
import MedicineSelectList from "./components/MedicineSelectList";
import MedicineTrendTable from "./components/MedicineTrendTable";

const flattenPendingRequestItems = (requests = []) =>
  (requests || [])
    .filter((req) => req && ["PENDING", "APPROVED"].includes(String(req.status || "").toUpperCase()))
    .flatMap((req) =>
      (req.items || []).map((item) => ({
        facility_id: req.facility_id,
        medicine_id: item.medicine_id,
        quantity: Number(item.quantity || 0),
      }))
    )
    .filter((item) => item.medicine_id && item.quantity > 0);

const flattenProgramMedicines = (programs = []) =>
  (programs || [])
    .filter((prog) => prog && String(prog.status || "").toUpperCase() !== "CANCELLED")
    .flatMap((prog) =>
      (prog.medicines || []).map((med) => ({
        facility_id: prog.facility_id,
        medicine_id: med.medicine_id,
        quantity_used: Number(med.quantity_used || 0),
        program_date: prog.program_date,
      }))
    )
    .filter((item) => item.medicine_id && item.quantity_used > 0);

const scopeRowsWithMedicine = (rows, facilityId, medicinesById) =>
  (rows || [])
    .filter((row) => !facilityId || facilityId === "ALL" || row.facility_id === facilityId)
    .map((row) => {
      const catalogMedicine = medicinesById.get(row.medicine_id);
      return {
        ...row,
        medicine: catalogMedicine
          ? {
              ...catalogMedicine,
              ...row.medicine,
              categories: row.medicine?.categories || catalogMedicine.categories,
            }
          : row.medicine,
      };
    });

const getNextForecastMonthIso = (referenceDate = new Date()) => {
  const nextMonth = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 1);
  return `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-01`;
};

export default function ForecastingModule() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const isBhw = profile?.role === "BHW";
  const canManageInventory = profile?.role === "PHARMA_I" || profile?.role === "PHARMA_II";
  const [facilities, setFacilities] = useState(() => getSnapshot(STORAGE_KEYS.FACILITIES, []));
  const [forecastRows, setForecastRows] = useState(() => getSnapshot(STORAGE_KEYS.FORECASTING, []));
  const [dispensingRows, setDispensingRows] = useState(() => getSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, []));
  const [inventoryRows, setInventoryRows] = useState(() => getSnapshot(STORAGE_KEYS.INVENTORY, []));
  const [thresholdRows, setThresholdRows] = useState(() => getSnapshot(STORAGE_KEYS.THRESHOLDS, []));
  const [pendingRequestRows, setPendingRequestRows] = useState(() =>
    flattenPendingRequestItems(getSnapshot(STORAGE_KEYS.REQUESTS, []))
  );
  const [programMedicineRows, setProgramMedicineRows] = useState(() =>
    flattenProgramMedicines(getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []))
  );
  const [catalogMedicines, setCatalogMedicines] = useState(() => getSnapshot(STORAGE_KEYS.MEDICINES, []));
  const [forecastError, setForecastError] = useState("");
  const [isPrintingPdf, setIsPrintingPdf] = useState(false);
  const [isLoading, setIsLoading] = useState(
    () =>
      getSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, []).length === 0 &&
      getSnapshot(STORAGE_KEYS.INVENTORY, []).length === 0
  );

  // Filters
  const [selectionMode, setSelectionMode] = useState("medicine"); // "medicine" | "category"
  const [selectedCategory, setSelectedCategory] = useState("");
  const [monthHorizon, setMonthHorizon] = useState(6); // 3, 6, or 12 months
  const [selectedMedicineId, setSelectedMedicineId] = useState("");
  const [choFacilityId, setChoFacilityId] = useState(profile?.facility_id || "");

  const isMountedRef = useRef(true);
  const loadIdRef = useRef(0);
  const hasAutoSyncedRef = useRef(false);
  const chartContainerRef = useRef(null);

  const referenceDate = useMemo(() => new Date(), []);
  const today = useMemo(() => formatDateTime(referenceDate), [referenceDate]);
  const assignedFacilityId = profile?.facility_id || null;
  const queryFacilityId = isBhw ? assignedFacilityId : null;
  const selectedFacilityId = isBhw
    ? assignedFacilityId
    : choFacilityId || assignedFacilityId || facilities[0]?.id || "ALL";

  const persistForecastSnapshotForFacilities = useCallback(
    async ({
      targetFacilities = [],
      dispensingData = [],
      inventoryData = [],
      thresholdsData = [],
      pendingData = [],
      programsData = [],
      medicinesData = [],
    }) => {
      if (isBhw || !supabase || !isCurrentNetworkOnline() || targetFacilities.length === 0) {
        return { count: 0, error: null };
      }

      const nextMonthIso = getNextForecastMonthIso(referenceDate);
      const nextMonthKey = nextMonthIso.slice(0, 7);
      const generatedAt = new Date().toISOString();
      const payloadMap = new Map();

      const groupByFacilityId = (rows) => {
        const map = new Map();
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const fid = row?.facility_id;
          if (!fid) continue;
          let bucket = map.get(fid);
          if (!bucket) {
            bucket = [];
            map.set(fid, bucket);
          }
          bucket.push(row);
        }
        return map;
      };

      const dispByFac = groupByFacilityId(dispensingData);
      const invByFac = groupByFacilityId(inventoryData);
      const threshByFac = groupByFacilityId(thresholdsData);
      const pendByFac = groupByFacilityId(pendingData);
      const progByFac = groupByFacilityId(programsData);
      const medMap = new Map((medicinesData || []).filter(Boolean).map((m) => [m.id || m.medicine_id, m]));

      targetFacilities.forEach((facility) => {
        if (!facility?.id) return;
        const facId = facility.id;
        // Pass forecastRows: [] when computing the snapshot to persist so previously stored
        // nextMonthIso forecast rows do not override freshly calculated modelTrajectory demand.
        const rows = buildMedicineTrendRows({
          dispensingRows: dispByFac.get(facId) || [],
          forecastRows: [],
          inventoryRows: invByFac.get(facId) || [],
          thresholdRows: threshByFac.get(facId) || [],
          pendingRequestRows: pendByFac.get(facId) || [],
          programRows: progByFac.get(facId) || [],
          facilities: [facility],
          medicines: medMap,
          monthWindow: 6,
          isCho: true,
          referenceDate,
        });

        rows.forEach((row) => {
          if (!row.medicineId || String(row.medicineId).startsWith("category:")) return;
          if ((row.historicalSeries?.length || 0) === 0 && Number(row.nextMonthDemand || 0) === 0) return;

          const matchedMonthPoint = row.modelForecastSeries?.find((pt) => pt.key === nextMonthKey);
          const predictedQty = Math.max(0, Math.round(Number(matchedMonthPoint?.value ?? row.nextMonthDemand ?? 0)));
          const conflictKey = `${row.medicineId}:${facId}:${nextMonthIso}`;
          payloadMap.set(conflictKey, {
            medicine_id: row.medicineId,
            facility_id: facId,
            forecast_month: nextMonthIso,
            predicted_quantity: predictedQty,
            generated_at: generatedAt,
          });
        });
      });

      const payload = Array.from(payloadMap.values());
      if (payload.length === 0) {
        return { count: 0, error: null };
      }

      const { error } = await supabase
        .from("forecasting")
        .upsert(payload, { onConflict: "medicine_id,facility_id,forecast_month" });

      if (error) {
        return { count: 0, error };
      }

      return { count: payload.length, forecastMonth: nextMonthIso, error: null };
    },
    [isBhw, referenceDate]
  );

  // Load data from Supabase backend with offline fallback
  const loadForecasting = useCallback(async ({ resyncSnapshot = false } = {}) => {
    const loadId = loadIdRef.current + 1;
    loadIdRef.current = loadId;

    if (isBhw && !queryFacilityId) {
      setIsLoading(false);
      return;
    }

    if (!isCurrentNetworkOnline()) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setForecastError("");

    const scope = (query) => (queryFacilityId ? query.eq("facility_id", queryFacilityId) : query);

    try {
      const [
        facilitiesResult,
        forecastResult,
        dispensingResult,
        inventoryResult,
        thresholdsResult,
        requestsResult,
        programsResult,
        medicinesResult,
      ] = await Promise.all([
        supabase
          .from("facilities")
          .select("id, facility_name, facility_code, facility_type")
          .eq("status", "ACTIVE")
          .order("facility_name", { ascending: true }),
        scope(
          supabase
            .from("forecasting")
            .select(`
              medicine_id,
              facility_id,
              forecast_month,
              predicted_quantity,
              facility:facilities(facility_name),
              medicine:medicines(generic_name, dosage, unit_of_measure, categories)
            `)
            .order("forecast_month", { ascending: true })
        ),
        scope(
          supabase
            .from("monthly_dispensing_summary")
            .select("facility_id, medicine_id, month, total_dispensed")
            .order("month", { ascending: true })
        ),
        scope(
          supabase
            .from("inventory")
            .select(`
              facility_id,
              medicine_id,
              quantity,
              expiration_date,
              batch_number,
              status,
              facility:facilities!inventory_facility_id_fkey(facility_name),
              medicine:medicines(generic_name, dosage, unit_of_measure, categories)
            `)
            .order("quantity", { ascending: true })
        ),
        scope(
          supabase
            .from("facility_medicine_thresholds")
            .select("facility_id, medicine_id, threshold")
        ),
        scope(
          supabase
            .from("medicine_requests")
            .select("facility_id, status, items:medicine_request_items(medicine_id, quantity)")
            .in("status", ["PENDING", "APPROVED"])
        ),
        scope(
          supabase
            .from("other_programs")
            .select("facility_id, status, program_date, medicines:program_medicines(medicine_id, quantity_used)")
            .neq("status", "CANCELLED")
        ),
        supabase
          .from("medicines")
          .select("id, generic_name, dosage, unit_of_measure, categories")
          .order("generic_name", { ascending: true }),
      ]);

      if (!isMountedRef.current || loadId !== loadIdRef.current) {
        return;
      }

      if (thresholdsResult?.error) {
        console.warn("[Forecasting] Thresholds query warning:", thresholdsResult.error);
      }
      if (requestsResult?.error) {
        console.warn("[Forecasting] Pending requests query warning:", requestsResult.error);
      }
      if (programsResult?.error) {
        console.warn("[Forecasting] Programs query warning:", programsResult.error);
      }

      const firstError = [facilitiesResult, forecastResult, dispensingResult, inventoryResult, medicinesResult].find(
        (res) => res.error
      )?.error;

      if (firstError) {
        const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, []);
        const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
        if (cachedDispensing.length === 0 && cachedInventory.length === 0) {
          setForecastError(firstError.message);
        }
        setIsLoading(false);
        return;
      }

      const activeFacilities = facilitiesResult.data || [];
      const scopedFacilityList = queryFacilityId
        ? activeFacilities.filter((facility) => facility.id === queryFacilityId)
        : activeFacilities;
      setFacilities(scopedFacilityList);

      if (!isBhw && activeFacilities[0]) {
        setChoFacilityId((current) => current || assignedFacilityId || activeFacilities[0].id);
      }

      const liveForecastData = forecastResult.data || [];
      const liveDispensingData = dispensingResult.data || [];
      const liveThresholdsData = thresholdsResult?.error
        ? getSnapshot(STORAGE_KEYS.THRESHOLDS, [])
        : thresholdsResult?.data || [];
      const livePendingData = requestsResult?.error
        ? flattenPendingRequestItems(getSnapshot(STORAGE_KEYS.REQUESTS, []))
        : flattenPendingRequestItems(requestsResult?.data || []);
      const liveProgramsData = programsResult?.error
        ? flattenProgramMedicines(getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []))
        : flattenProgramMedicines(programsResult?.data || []);
      const liveMedicinesData = medicinesResult.data || [];

      const thresholdMap = new Map();
      liveThresholdsData.forEach((t) => {
        if (t.facility_id && t.medicine_id) {
          thresholdMap.set(`${t.facility_id}:${t.medicine_id}`, Number(t.threshold || 0));
        }
      });
      const inventoryData = (inventoryResult.data || []).map((row) => ({
        ...row,
        threshold: thresholdMap.get(`${row.facility_id}:${row.medicine_id}`) ?? 0,
      }));

      setForecastRows(liveForecastData);
      setDispensingRows(liveDispensingData);
      setThresholdRows(liveThresholdsData);
      setPendingRequestRows(livePendingData);
      setProgramMedicineRows(liveProgramsData);
      setInventoryRows(inventoryData);
      setCatalogMedicines(liveMedicinesData);

      // Persist fresh snapshots for offline access without clobbering richer or cross-facility caches
      if (facilitiesResult.data) saveSnapshot(STORAGE_KEYS.FACILITIES, activeFacilities);
      if (forecastResult.data) {
        const mergedForecast = queryFacilityId
          ? [
              ...getSnapshot(STORAGE_KEYS.FORECASTING, []).filter((r) => r?.facility_id !== queryFacilityId),
              ...liveForecastData,
            ]
          : liveForecastData;
        saveSnapshot(STORAGE_KEYS.FORECASTING, mergedForecast);
      }
      if (dispensingResult.data) {
        const mergedDispensingSummary = queryFacilityId
          ? [
              ...getSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, []).filter((r) => r?.facility_id !== queryFacilityId),
              ...liveDispensingData,
            ]
          : liveDispensingData;
        saveSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, mergedDispensingSummary);
      }
      if (inventoryData && getSnapshot(STORAGE_KEYS.INVENTORY, []).length === 0) {
        saveSnapshot(STORAGE_KEYS.INVENTORY, inventoryData);
      }
      if (!queryFacilityId && thresholdsResult?.data) saveSnapshot(STORAGE_KEYS.THRESHOLDS, liveThresholdsData);
      if (medicinesResult.data) saveSnapshot(STORAGE_KEYS.MEDICINES, liveMedicinesData);

      setIsLoading(false);

      // Keep the forecasting snapshot table synchronized for CHO pharmacists on initial load & manual refresh
      if (
        !isBhw &&
        (!hasAutoSyncedRef.current || resyncSnapshot) &&
        scopedFacilityList.length > 0 &&
        liveDispensingData.length > 0
      ) {
        hasAutoSyncedRef.current = true;
        persistForecastSnapshotForFacilities({
          targetFacilities: scopedFacilityList,
          dispensingData: liveDispensingData,
          forecastData: liveForecastData,
          inventoryData,
          thresholdsData: liveThresholdsData,
          pendingData: livePendingData,
          programsData: liveProgramsData,
          medicinesData: liveMedicinesData,
        })
          .then(async ({ count, error }) => {
            if (error || count === 0 || !isMountedRef.current) return;
            const refreshed = await supabase
              .from("forecasting")
              .select(`
                medicine_id,
                facility_id,
                forecast_month,
                predicted_quantity,
                facility:facilities(facility_name),
                medicine:medicines(generic_name, dosage, unit_of_measure, categories)
              `)
              .order("forecast_month", { ascending: true });
            if (!refreshed.error && refreshed.data && isMountedRef.current) {
              setForecastRows(refreshed.data);
              saveSnapshot(STORAGE_KEYS.FORECASTING, refreshed.data);
            }
          })
          .catch(() => {});
      }
    } catch (error) {
      if (!isMountedRef.current || loadId !== loadIdRef.current) {
        return;
      }

      console.warn("loadForecasting fetch failed, using snapshot:", error);
      const cachedDispensing = getSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, []);
      const cachedInventory = getSnapshot(STORAGE_KEYS.INVENTORY, []);
      if (cachedDispensing.length === 0 && cachedInventory.length === 0) {
        setForecastError(formatUserFacingError(error, "Unable to load forecasting analytics right now. Please try again."));
      }
      setIsLoading(false);
    }
  }, [assignedFacilityId, isBhw, persistForecastSnapshotForFacilities, queryFacilityId]);

  useEffect(() => {
    isMountedRef.current = true;
    const timer = setTimeout(() => {
      if (isMountedRef.current) {
        loadForecasting();
      }
    }, 0);
    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
    };
  }, [loadForecasting]);

  useDomainRefresh(
    [
      PRDS_DOMAINS.MEDICINES,
      PRDS_DOMAINS.FACILITIES,
      PRDS_DOMAINS.INVENTORY,
      PRDS_DOMAINS.DISPENSING,
      PRDS_DOMAINS.REQUESTS,
      PRDS_DOMAINS.OTHER_PROGRAMS,
      PRDS_DOMAINS.FORECASTING,
    ],
    () => {
      if (isMountedRef.current) {
        loadForecasting();
      }
    }
  );

  // Compute analytics using Simple Linear Regression
  const scopedFacilities = useMemo(
    () =>
      selectedFacilityId === "ALL"
        ? facilities
        : facilities.filter((facility) => facility.id === selectedFacilityId),
    [facilities, selectedFacilityId]
  );

  const selectedFacilityLabel = useMemo(() => {
    if (selectedFacilityId === "ALL") {
      return "All Facilities (City-Wide)";
    }
    return (
      facilities.find((facility) => facility.id === selectedFacilityId)?.facility_name ||
      "Selected Facility"
    );
  }, [facilities, selectedFacilityId]);

  const medicinesById = useMemo(
    () => new Map(catalogMedicines.map((medicine) => [medicine.id, medicine])),
    [catalogMedicines]
  );
  const scopedForecastRows = useMemo(
    () => scopeRowsWithMedicine(forecastRows, selectedFacilityId, medicinesById),
    [forecastRows, medicinesById, selectedFacilityId]
  );
  const scopedDispensingRows = useMemo(
    () => scopeRowsWithMedicine(dispensingRows, selectedFacilityId, medicinesById),
    [dispensingRows, medicinesById, selectedFacilityId]
  );
  const scopedInventoryRows = useMemo(
    () => scopeRowsWithMedicine(inventoryRows, selectedFacilityId, medicinesById),
    [inventoryRows, medicinesById, selectedFacilityId]
  );
  const scopedThresholdRows = useMemo(
    () => scopeRowsWithMedicine(thresholdRows, selectedFacilityId, medicinesById),
    [thresholdRows, medicinesById, selectedFacilityId]
  );
  const scopedPendingRequestRows = useMemo(
    () => scopeRowsWithMedicine(pendingRequestRows, selectedFacilityId, medicinesById),
    [pendingRequestRows, medicinesById, selectedFacilityId]
  );
  const scopedProgramMedicineRows = useMemo(
    () => scopeRowsWithMedicine(programMedicineRows, selectedFacilityId, medicinesById),
    [programMedicineRows, medicinesById, selectedFacilityId]
  );

  const categoriesWithCounts = useMemo(() => {
    const counts = new Map();
    catalogMedicines.forEach((med) => {
      const cats = parseMedicineCategories(med.categories);
      cats.forEach((cat) => {
        counts.set(cat, (counts.get(cat) || 0) + 1);
      });
    });

    return [...counts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => a.category.localeCompare(b.category));
  }, [catalogMedicines]);

  const categoryOptions = useMemo(() => {
    return categoriesWithCounts.map((c) => c.category);
  }, [categoriesWithCounts]);

  const effectiveCategory = selectedCategory || categoryOptions[0] || "";

  const selectedFacilityObj = useMemo(
    () => facilities.find((facility) => facility.id === selectedFacilityId) || null,
    [facilities, selectedFacilityId]
  );

  const targetIsChoFacility = useMemo(() => {
    if (isBhw) return false;
    return selectedFacilityId === "ALL" || isChoFacility(selectedFacilityObj || selectedFacilityId);
  }, [isBhw, selectedFacilityId, selectedFacilityObj]);

  const effectivePendingRequestRows = useMemo(
    () => (targetIsChoFacility ? [] : scopedPendingRequestRows),
    [scopedPendingRequestRows, targetIsChoFacility]
  );

  // Base facility analytics (unfiltered, full ranked list for bottom tables & comparisons)
  const baseAnalyticsRows = useMemo(() => {
    return {
      dispensingRows: scopedDispensingRows,
      forecastRows: scopedForecastRows,
      inventoryRows: scopedInventoryRows,
      thresholdRows: scopedThresholdRows,
      pendingRequestRows: effectivePendingRequestRows,
      programRows: scopedProgramMedicineRows,
    };
  }, [
    scopedDispensingRows,
    scopedForecastRows,
    scopedInventoryRows,
    scopedThresholdRows,
    effectivePendingRequestRows,
    scopedProgramMedicineRows,
  ]);

  const baseAnalytics = useMemo(() => {
    return buildForecastAnalytics({
      ...baseAnalyticsRows,
      facilities: scopedFacilities,
      medicines: catalogMedicines,
      monthWindow: monthHorizon,
      isCho: !isBhw,
      targetIsChoFacility,
      referenceDate,
    });
  }, [baseAnalyticsRows, monthHorizon, scopedFacilities, catalogMedicines, isBhw, targetIsChoFacility, referenceDate]);

  const analytics = baseAnalytics || {};

  // All ranked trending medicines (unfiltered for bottom tables & forms)
  const allTrendingMedicines = useMemo(() => {
    return baseAnalytics?.trendingMedicines || [];
  }, [baseAnalytics]);

  // Category aggregate analytics when in category mode (only affects the graph!)
  const categoryForecastRow = useMemo(() => {
    if (selectionMode !== "category" || !effectiveCategory) return null;

    const catRows = buildCategoryForecastRows({
      category: effectiveCategory,
      dispensingRows: scopedDispensingRows,
      forecastRows: scopedForecastRows,
      inventoryRows: scopedInventoryRows,
      thresholdRows: scopedThresholdRows,
      pendingRequestRows: effectivePendingRequestRows,
      programRows: scopedProgramMedicineRows,
      medicines: catalogMedicines,
    });

    const catTrends = buildMedicineTrendRows({
      ...catRows,
      facilities: scopedFacilities,
      medicines: catalogMedicines,
      monthWindow: monthHorizon,
      isCho: !isBhw,
      targetIsChoFacility,
      referenceDate,
    });

    return catTrends?.[0] || null;
  }, [
    selectionMode,
    effectiveCategory,
    scopedDispensingRows,
    scopedForecastRows,
    scopedInventoryRows,
    scopedThresholdRows,
    effectivePendingRequestRows,
    scopedProgramMedicineRows,
    scopedFacilities,
    catalogMedicines,
    monthHorizon,
    isBhw,
    targetIsChoFacility,
    referenceDate,
  ]);

  // Set default selected medicine
  useEffect(() => {
    if (allTrendingMedicines.length > 0) {
      const exists = allTrendingMedicines.some((r) => r.medicineId === selectedMedicineId);
      if (!exists) {
        const nextMedicineId = allTrendingMedicines[0].medicineId;
        const timer = setTimeout(() => {
          setSelectedMedicineId(nextMedicineId);
        }, 0);
        return () => clearTimeout(timer);
      }
    }
    return undefined;
  }, [allTrendingMedicines, selectedMedicineId]);

  // Set default selected category
  useEffect(() => {
    if (!selectedCategory && categoryOptions.length > 0) {
      const nextCategory = categoryOptions[0];
      const timer = setTimeout(() => {
        setSelectedCategory(nextCategory);
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [categoryOptions, selectedCategory]);

  // Currently selected row driving the graph & action findings (category aggregate OR individual medicine)
  const selectedRow = useMemo(() => {
    if (selectionMode === "category") {
      return categoryForecastRow;
    }
    return (
      allTrendingMedicines.find((r) => r.medicineId === selectedMedicineId) ||
      allTrendingMedicines[0] ||
      null
    );
  }, [selectionMode, categoryForecastRow, allTrendingMedicines, selectedMedicineId]);

  // Chart data for selected row (affects the graph only)
  const chartSeriesData = useMemo(() => {
    if (!selectedRow) return [];

    const resolvedForecastSeries =
      selectedRow.chartForecastSeries?.length > 0
        ? selectedRow.chartForecastSeries
        : selectedRow.futureForecastSeries?.length > 0
        ? selectedRow.futureForecastSeries
        : (selectedRow.modelForecastSeries || selectedRow.forecastSeries || []);

    return buildMedicineChartSeries({
      historicalSeries: selectedRow.historicalSeries || [],
      forecastSeries: resolvedForecastSeries,
      slope: selectedRow.slope ?? 0,
      intercept: selectedRow.intercept ?? selectedRow.latestHistorical ?? 0,
      horizon: monthHorizon,
    });
  }, [monthHorizon, selectedRow]);

  // Plain-language action findings for selected row
  const actionFindings = useMemo(() => {
    return buildMedicineActionFindings(selectedRow, { isCho: !isBhw, targetIsChoFacility });
  }, [isBhw, selectedRow, targetIsChoFacility]);

  // Individual medicine used for Barangay Health Stations Stock Check (unaffected by category filtering)
  const stockComparisonMedicine = useMemo(() => {
    if (selectionMode === "medicine" && selectedRow?.medicineId && !selectedRow.medicineId.startsWith("category:")) {
      return selectedRow;
    }
    return (
      allTrendingMedicines.find((m) => m.medicineId === selectedMedicineId) ||
      allTrendingMedicines[0] ||
      null
    );
  }, [selectionMode, selectedRow, allTrendingMedicines, selectedMedicineId]);

  // Cross-facility stock balance for Barangay Health Stations only (excludes CHO Central Office)
  const facilityStockBalance = useMemo(() => {
    if (!stockComparisonMedicine?.medicineId || isBhw) return [];
    return buildFacilityStockComparison({
      inventoryRows,
      dispensingRows,
      thresholdRows,
      medicineId: stockComparisonMedicine.medicineId,
      facilities,
      excludeCho: true,
      referenceDate,
    });
  }, [dispensingRows, facilities, inventoryRows, thresholdRows, isBhw, stockComparisonMedicine, referenceDate]);

  const handleDispenseStock = useCallback(
    (row) => {
      navigate("/dispensing", {
        state: {
          activeTab: "DISPENSE",
          prefillMedicineId: row?.medicineId,
          prefillMedicineName: `${row?.genericName || ""} ${row?.dosage || ""}`.trim(),
        },
      });
    },
    [navigate]
  );

  const handleCreateRequisition = useCallback(
    (row, quantity, targetFacilityId = "") => {
      const resolvedFacilityId =
        targetFacilityId || (selectedFacilityId && selectedFacilityId !== "ALL" ? selectedFacilityId : "");
      navigate("/requests", {
        state: {
          openNewRequest: true,
          prefillFacilityId: resolvedFacilityId,
          prefillMedicineId: row?.medicineId,
          prefillQuantity: quantity,
          prefillMedicineLabel: `${row?.genericName || ""} ${row?.dosage || ""}`.trim(),
        },
      });
    },
    [navigate, selectedFacilityId]
  );

  const handleRestockInventory = useCallback(
    (row) => {
      const medId = row?.medicineId && !String(row.medicineId).startsWith("category:")
        ? row.medicineId
        : "";
      navigate("/inventory", {
        state: {
          openAddStock: true,
          prefillMedicineId: medId,
        },
      });
    },
    [navigate]
  );

  const handleInitiateReturn = useCallback(
    (row, quantity) => {
      navigate("/stock-returns", {
        state: {
          openNewReturn: true,
          prefillMedicineId: row?.medicineId,
          prefillQuantity: quantity,
          prefillMedicineLabel: `${row?.genericName || ""} ${row?.dosage || ""}`.trim(),
        },
      });
    },
    [navigate]
  );

  // Next month demand across all medicines
  const nextMonthTotalDemand = useMemo(() => {
    return allTrendingMedicines.reduce((sum, m) => sum + Number(m.nextMonthDemand || 0), 0);
  }, [allTrendingMedicines]);

  // Medicines with safe stock on hand (not out of stock, not critically low)
  const healthyStockCount = useMemo(() => {
    return allTrendingMedicines.filter((m) => {
      const stock = Number(m.stockQuantity || 0);
      const riskType = m.circularRisk?.type;
      return stock > 0 && riskType !== "stockout" && riskType !== "critical";
    }).length;
  }, [allTrendingMedicines]);

  const handlePrintForecast = useCallback(async () => {
    if (!allTrendingMedicines || allTrendingMedicines.length === 0 || isPrintingPdf) {
      return;
    }

    setIsPrintingPdf(true);
    try {
      const { generateForecastPdfBlob, rasterizeChartSvgToPngDataUrl } = await import(
        "@shared/utils/forecastingPdfGenerator"
      );
      const svgEl =
        chartContainerRef.current?.querySelector("svg.recharts-surface") ||
        chartContainerRef.current?.querySelector("svg");
      const chartPng = svgEl ? await rasterizeChartSvgToPngDataUrl(svgEl, { scale: 3 }) : null;

      const maxChartVal = chartSeriesData.reduce((acc, point) => {
        let next = acc;
        if (point?.historical != null) next = Math.max(next, point.historical);
        if (point?.projected != null) next = Math.max(next, point.projected);
        return next;
      }, 0);
      const currentStockVal = selectedRow?.stockQuantity ?? null;
      const thresholdVal = selectedRow?.threshold ?? null;
      const showStockLine =
        currentStockVal != null &&
        currentStockVal > 0 &&
        (maxChartVal === 0 || currentStockVal <= Math.max(maxChartVal * 2.5, 100));
      const showThresholdLine =
        thresholdVal != null &&
        thresholdVal > 0 &&
        (maxChartVal === 0 || thresholdVal <= Math.max(maxChartVal * 2.5, 100));

      const selectedTitle =
        selectionMode === "category"
          ? `Category: ${effectiveCategory}`
          : selectedRow
          ? `${selectedRow.genericName} ${selectedRow.dosage || ""}`.trim()
          : "Medicine Forecast";

      const printedByLabel = [
        profile?.full_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(" "),
        profile?.role,
      ]
        .filter(Boolean)
        .join(" | ");

      const pdfBlob = generateForecastPdfBlob({
        facilityLabel: selectedFacilityLabel,
        monthHorizon,
        generatedAtLabel: formatDateTime(new Date()),
        printedByLabel,
        nextMonthTotalDemand,
        totalProjectedDemand: analytics.totalProjectedDemand ?? 0,
        stockoutRiskCount: analytics.stockoutRiskCount ?? 0,
        stockoutRiskPercent: analytics.stockoutRiskPercent ?? 0,
        healthyStockCount,
        increasingCount: analytics.increasingCount ?? 0,
        avgForecastAccuracy: analytics.avgForecastAccuracy ?? null,
        selectedTitle,
        selectedCategory: selectionMode === "category" ? "" : selectedRow?.category || "",
        selectedFacilityName: selectedRow?.facilityName || selectedFacilityLabel,
        selectedRow,
        actionFindings,
        chartPng,
        showStockLine,
        showThresholdLine,
        facilityStockBalance: !isBhw && stockComparisonMedicine ? facilityStockBalance : [],
        allTrendingMedicines,
        isCho: !isBhw,
        targetIsChoFacility,
      });

      const baseFilename = buildForecastPrintTitle(selectedFacilityLabel, monthHorizon);
      downloadExportFile({
        filename: `${baseFilename}.pdf`,
        blob: pdfBlob,
        format: "PDF",
        recordCount: allTrendingMedicines.length,
      });
    } catch (err) {
      if (isMountedRef.current) {
        setForecastError(formatUserFacingError(err, "Unable to generate PDF forecast report."));
      }
    } finally {
      if (isMountedRef.current) {
        setIsPrintingPdf(false);
      }
    }
  }, [
    actionFindings,
    allTrendingMedicines,
    analytics.avgForecastAccuracy,
    analytics.increasingCount,
    analytics.stockoutRiskCount,
    analytics.stockoutRiskPercent,
    analytics.totalProjectedDemand,
    chartSeriesData,
    effectiveCategory,
    facilityStockBalance,
    healthyStockCount,
    isBhw,
    isPrintingPdf,
    monthHorizon,
    nextMonthTotalDemand,
    profile,
    selectedFacilityLabel,
    selectedRow,
    selectionMode,
    stockComparisonMedicine,
    targetIsChoFacility,
  ]);

  return (
    <AdminShell currentDateTime={today} profile={profile} onSignOut={logoutUser}>
      <div className="space-y-4">
        {forecastError && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {forecastError}
          </p>
        )}

        {/* 1. Header Section */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-[#1F4E5A]">
              Forecasting
            </p>
            <h1 className="mt-0.5 text-2xl font-black text-[#1B2B30]">Medicine Supply & Demand Forecast</h1>
            <p className="mt-0.5 text-xs font-semibold text-[#5B7077]">
              Projected medicine needs and stock coverage.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintForecast}
              disabled={isLoading || isPrintingPdf || allTrendingMedicines.length === 0}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] px-3.5 text-xs font-bold text-[#1B2B30] shadow-2xs transition hover:border-[#1F4E5A] hover:bg-[#EBF3F5] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              title="Download forecast report as PDF"
            >
              <Printer className={`h-3.5 w-3.5 text-[#5B7077] ${isPrintingPdf ? "animate-pulse" : ""}`} />
              {isPrintingPdf ? "Preparing PDF..." : "Print"}
            </button>
            <button
              type="button"
              onClick={() => loadForecasting({ resyncSnapshot: true })}
              disabled={isLoading}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] px-3.5 text-xs font-bold text-[#1B2B30] shadow-2xs transition hover:border-[#1F4E5A] hover:bg-[#EBF3F5] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-[#1F4E5A]" : "text-[#5B7077]"}`} />
              Refresh
            </button>
          </div>
        </section>

        {/* 2. Top 4 KPI Metric Cards */}
        <section className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Expected Need */}
          <div className="flex flex-col justify-between rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-4 shadow-xs transition hover:border-[#1F4E5A]/40">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
                Expected Need
              </span>
              <span className="rounded-lg bg-[#E5EFF1] p-1.5 text-[#1F4E5A] shrink-0">
                <Calendar className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-black leading-none tracking-tight text-[#1F4E5A]">
                ~{formatNumber(nextMonthTotalDemand)}{" "}
                <span className="text-xs font-bold text-[#5B7077]">units</span>
              </p>
              <p className="mt-2 text-[11px] font-medium text-[#5B7077] truncate">
                Next mo · {monthHorizon === 12 ? "1-yr" : `${monthHorizon}-mo`} total: ~{formatNumber(analytics.totalProjectedDemand ?? 0)}
              </p>
            </div>
          </div>

          {/* Card 2: Low Stock */}
          <div className="flex flex-col justify-between rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-4 shadow-xs transition hover:border-[#D9826B]/50">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
                Low Stock
              </span>
              <span className="rounded-lg bg-[#FBE9E3] p-1.5 text-[#8F3F2B] shrink-0">
                <AlertTriangle className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-black leading-none tracking-tight text-[#D9826B]">
                {analytics.stockoutRiskCount ?? 0}{" "}
                <span className="text-xs font-bold text-[#5B7077]">items</span>
              </p>
              <p className="mt-2 text-[11px] font-medium text-[#5B7077] truncate">
                {analytics.stockoutRiskPercent ?? 0}% need restock
              </p>
            </div>
          </div>

          {/* Card 3: Good Stock */}
          <div className="flex flex-col justify-between rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-4 shadow-xs transition hover:border-[#4C9F80]/40">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
                Good Stock
              </span>
              <span className="rounded-lg bg-[#E8F5F1] p-1.5 text-[#2D7A5D] shrink-0">
                <ShieldCheck className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-black leading-none tracking-tight text-[#2D7A5D]">
                {healthyStockCount}{" "}
                <span className="text-xs font-bold text-[#5B7077]">items</span>
              </p>
              <p className="mt-2 text-[11px] font-medium text-[#5B7077] truncate">
                &ge; 1 mo stock left
              </p>
            </div>
          </div>

          {/* Card 4: Rising Demand */}
          <div className="flex flex-col justify-between rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-4 shadow-xs transition hover:border-[#1F4E5A]/40">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#5B7077]">
                Rising Demand
              </span>
              <span className="rounded-lg bg-[#E5EFF1] p-1.5 text-[#1F4E5A] shrink-0">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-black leading-none tracking-tight text-[#1B2B30]">
                {analytics.increasingCount ?? 0}{" "}
                <span className="text-xs font-bold text-[#5B7077]">items</span>
              </p>
              <p className="mt-2 text-[11px] font-medium text-[#5B7077] truncate">
                Upward monthly trend
              </p>
            </div>
          </div>
        </section>

        {/* 3. Filter & Horizon Toolbar */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-3">
            {!isBhw && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#5B7077]">Facility:</span>
                <div className="relative inline-flex items-center">
                  <Building2 className="pointer-events-none absolute left-3 h-4 w-4 text-[#5B7077]" />
                  <select
                    aria-label="Health Facility"
                    value={selectedFacilityId || ""}
                    onChange={(event) => setChoFacilityId(event.target.value)}
                    className="h-9 max-w-76 rounded-lg border border-[#CFDDE0] bg-[#F4F8F8] pl-9 pr-8 text-xs font-bold text-[#1B2B30] outline-none transition focus:border-[#1F4E5A] focus:ring-2 focus:ring-[#1F4E5A]/20 cursor-pointer"
                  >
                    <option value="ALL">All Facilities (City-Wide)</option>
                    {(facilities || []).map((facility) => (
                      <option key={facility.id} value={facility.id}>
                        {facility.facility_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Forecast Horizon Toggle */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#5B7077]">Timeline:</span>
              <div className="inline-flex items-center rounded-lg border border-[#CFDDE0] bg-[#E5EFF1] p-0.5 text-xs">
                {[
                  { value: 3, label: "3 Months" },
                  { value: 6, label: "6 Months" },
                  { value: 12, label: "1 Year" },
                ].map((hz) => (
                  <button
                    key={hz.value}
                    type="button"
                    onClick={() => setMonthHorizon(hz.value)}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition cursor-pointer ${
                      monthHorizon === hz.value
                        ? "bg-[#1F4E5A] text-white shadow-2xs"
                        : "text-[#5B7077] hover:text-[#1B2B30]"
                    }`}
                  >
                    {hz.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4. Middle 2-Column Interactive Section */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Select Medicine List */}
          <div className="lg:col-span-4 xl:col-span-3">
            <MedicineSelectList
              mode={selectionMode}
              onModeChange={setSelectionMode}
              medicines={allTrendingMedicines}
              selectedMedicineId={selectedMedicineId}
              onSelectMedicine={(medId) => {
                setSelectedMedicineId(medId);
                setSelectionMode("medicine");
              }}
              categories={categoriesWithCounts}
              selectedCategory={effectiveCategory}
              onSelectCategory={setSelectedCategory}
            />
          </div>

          {/* Right: Selected Medicine Detail & 3-Series Projection Chart */}
          <div className="lg:col-span-8 xl:col-span-9">
            <section className="flex h-full flex-col justify-between rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CFDDE0] pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-black text-[#1B2B30]">
                      {selectionMode === "category"
                        ? `Category: ${effectiveCategory}`
                        : selectedRow
                        ? `${selectedRow.genericName} ${selectedRow.dosage || ""}`.trim()
                        : "Select a medicine"}
                    </h2>
                    {selectedRow?.category && selectionMode !== "category" && (
                      <span className="rounded-md bg-[#E5EFF1] px-2 py-0.5 text-[10px] font-bold text-[#1F4E5A]">
                        {selectedRow.category}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#5B7077]">
                    {selectedFacilityId === "ALL" && (
                      <>
                        <span className="inline-flex items-center gap-1 text-[#1B2B30]">
                          <Building2 className="h-3.5 w-3.5 text-[#1F4E5A]" />
                          {selectedRow?.facilityName || selectedFacilityLabel}
                        </span>
                        <span className="text-[#CFDDE0]">•</span>
                      </>
                    )}
                    <span>
                      Expected Need: <strong className="text-[#1B2B30]">~{formatNumber(selectedRow?.nextMonthDemand || 0)} units/mo</strong>
                      {selectedRow?.horizonProjectedDemand > 0 && (
                        <span className="ml-1 text-[11px] font-medium text-[#5B7077]">
                          (~{formatNumber(selectedRow.horizonProjectedDemand)} over {monthHorizon}m)
                        </span>
                      )}
                    </span>
                    <span className="text-[#CFDDE0]">•</span>
                    <span>
                      Reliability:{" "}
                      <strong className="text-[#1B2B30]">
                        {selectedRow?.reliabilityMeta?.label || "Needs Data"}
                      </strong>
                      {selectedRow?.forecastAccuracy != null && (
                        <span className="ml-1 text-[11px] font-bold text-[#2D7A5D]">
                          ({selectedRow.forecastAccuracy}% match)
                        </span>
                      )}
                    </span>
                    {selectedRow?.onOrderQuantity > 0 && (
                      <span className="inline-flex items-center rounded bg-[#E5EFF1] px-1.5 py-0.5 text-[10.5px] font-bold text-[#1F4E5A]">
                        On Order: +{formatNumber(selectedRow.onOrderQuantity)}
                      </span>
                    )}
                    {selectedRow?.expiredStockQuantity > 0 && (
                      <span className="inline-flex items-center rounded bg-[#FBE9E3] px-1.5 py-0.5 text-[10.5px] font-bold text-[#8F3F2B]">
                        Expired: {formatNumber(selectedRow.expiredStockQuantity)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Stock Status Badge */}
                {selectedRow && (() => {
                  const status = getSimpleStockStatus(selectedRow);
                  return (
                    <div className="shrink-0">
                      <span className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-bold ${status.badgeClass}`}>
                        {status.key === "good" ? (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {status.label} ({formatNumber(selectedRow.stockQuantity || 0)})
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Projection Chart with Stock and Buffer Lines */}
              <div ref={chartContainerRef} className="mt-3">
                <ForecastingProjectionChart
                  data={chartSeriesData}
                  currentStock={selectedRow?.stockQuantity}
                  threshold={selectedRow?.threshold}
                  height={290}
                />
              </div>

              {/* Plain-Language Action Findings Strip */}
              {selectedRow && (() => {
                const simpleAction = formatSimpleForecastAction(actionFindings);
                const simpleTrend = formatSimpleUsageTrend(actionFindings.pace);
                const actionQty = actionFindings.action?.quantity ?? actionFindings.actionQuantity ?? 0;
                return (
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#CFDDE0]/60 pt-3.5 sm:grid-cols-3">
                  {/* Box 1: Stock Left */}
                  <div
                    className={`flex flex-col justify-between rounded-xl border p-4 shadow-2xs ${
                      actionFindings.runout.severity === "critical"
                        ? "border-[#D9826B]/40 bg-[#FBE9E3]/50"
                        : actionFindings.runout.severity === "warning"
                        ? "border-[#D9826B]/30 bg-[#FBE9E3]/25"
                        : "border-[#CFDDE0] bg-[#F4F8F8]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-[#5B7077]">
                        <Clock className="h-3.5 w-3.5 text-[#5B7077]" />
                        <span>Stock Left</span>
                      </div>
                      <p
                        className={`mt-2 text-sm font-black ${
                          actionFindings.runout.severity === "critical"
                            ? "text-[#8F3F2B]"
                            : actionFindings.runout.severity === "warning"
                            ? "text-[#D9826B]"
                            : "text-[#1B2B30]"
                        }`}
                      >
                        {actionFindings.runout.label}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-[#5B7077] line-clamp-2">
                        {actionFindings.runout.subtext}
                      </p>
                    </div>
                  </div>

                  {/* Box 2: Suggested Action */}
                  <div
                    className={`flex flex-col justify-between rounded-xl border p-4 shadow-2xs ${
                      simpleAction.tone === "critical"
                        ? "border-[#D9826B]/40 bg-[#FBE9E3]/50"
                        : simpleAction.tone === "action"
                        ? "border-[#4C9F80]/40 bg-[#E8F5F1]/50"
                        : simpleAction.tone === "info"
                        ? "border-[#1F4E5A]/30 bg-[#E5EFF1]/50"
                        : simpleAction.tone === "warning"
                        ? "border-[#D9826B]/30 bg-[#FBE9E3]/25"
                        : "border-[#CFDDE0] bg-[#F4F8F8]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-[#5B7077]">
                        <PackageCheck className="h-3.5 w-3.5 text-[#5B7077]" />
                        <span>Suggested Action</span>
                      </div>
                      <p
                        className={`mt-2 text-sm font-black ${
                          simpleAction.tone === "critical"
                            ? "text-[#8F3F2B]"
                            : simpleAction.tone === "action"
                            ? "text-[#2D7A5D]"
                            : simpleAction.tone === "info"
                            ? "text-[#1F4E5A]"
                            : simpleAction.tone === "warning"
                            ? "text-[#D9826B]"
                            : "text-[#1B2B30]"
                        }`}
                      >
                        {simpleAction.label}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-[#5B7077] line-clamp-2">
                        {simpleAction.subtext}
                      </p>
                    </div>

                    {/* Actionable Triggers */}
                    {actionFindings.action.type === "dispense_fefo" && (
                      <button
                        type="button"
                        onClick={() => handleDispenseStock(selectedRow)}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2D7A5D] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#235f48] cursor-pointer"
                        title="Open Dispensing to use oldest batches first"
                      >
                        <Pill className="h-3.5 w-3.5" />
                        Dispense First ({actionQty})
                      </button>
                    )}
                    {actionFindings.action.type === "near_expiry_bhw" && (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleDispenseStock(selectedRow)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#2D7A5D] px-2 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#235f48] cursor-pointer"
                          title="Dispense near-expiry stock locally"
                        >
                          <Pill className="h-3.5 w-3.5 shrink-0" />
                          Dispense
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInitiateReturn(selectedRow, actionQty)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#D9826B] px-2 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#bf6f5a] cursor-pointer"
                          title="Return near-expiry batch to City Health Office (CHO)"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          Return ({actionQty})
                        </button>
                      </div>
                    )}
                    {!isBhw && canManageInventory && (actionFindings.action.type === "restock_urgent" || actionFindings.action.type === "restock") && (
                      <button
                        type="button"
                        onClick={() => handleRestockInventory(selectedRow)}
                        className={`mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer ${
                          actionFindings.action.type === "restock_urgent"
                            ? "bg-[#8F3F2B] hover:bg-[#723222]"
                            : "bg-[#1F4E5A] hover:bg-[#163a43]"
                        }`}
                        title="Open Inventory Add Stock to record supplier deliveries when available"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Stock
                      </button>
                    )}
                    {isBhw && (actionFindings.action.type === "emergency" || actionFindings.action.type === "reorder") && (
                      <button
                        type="button"
                        onClick={() =>
                          handleCreateRequisition(
                            selectedRow,
                            actionQty || (actionFindings.action.type === "emergency" ? 50 : 100)
                          )
                        }
                        className={`mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer ${
                          actionFindings.action.type === "emergency"
                            ? "bg-[#8F3F2B] hover:bg-[#723222]"
                            : "bg-[#1F4E5A] hover:bg-[#163a43]"
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Request (+{actionQty || (actionFindings.action.type === "emergency" ? 50 : 100)})
                      </button>
                    )}
                    {actionFindings.action.type === "return" && (
                      <button
                        type="button"
                        onClick={() => handleInitiateReturn(selectedRow, actionQty)}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#D9826B] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#bf6f5a] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Return ({actionQty})
                      </button>
                    )}
                  </div>

                  {/* Box 3: Usage Trend */}
                  <div className="flex flex-col justify-between rounded-xl border border-[#CFDDE0] bg-[#F4F8F8] p-4 shadow-2xs">
                    <div>
                      <div className="flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-[#5B7077]">
                        <Activity className="h-3.5 w-3.5 text-[#5B7077]" />
                        <span>Usage Trend</span>
                      </div>
                      <p className="mt-2 text-sm font-black text-[#1B2B30]">
                        {simpleTrend.label}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-[#5B7077] line-clamp-2">
                        {simpleTrend.subtext}
                      </p>
                    </div>
                  </div>
                </div>
                );
              })()}
            </section>
          </div>
        </section>

        {/* Barangay Health Stations Stock Check for CHO Users */}
        {!isBhw && stockComparisonMedicine && facilityStockBalance.length > 0 && (
          <section className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CFDDE0] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F4E5A]/10 text-[#1F4E5A]">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-[#1B2B30]">
                    Health Center Stock: {stockComparisonMedicine.genericName} {stockComparisonMedicine.dosage || ""}
                  </h3>
                  <p className="text-xs font-semibold text-[#5B7077]">
                    Stock and stock left across health centers.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-[#5B7077]">
                <span className="inline-flex items-center gap-1 rounded-md bg-[#FBE9E3] border border-[#D9826B]/25 px-2 py-0.5 text-[11px] font-bold text-[#8F3F2B]">
                  {facilityStockBalance.filter((f) => f.status === "deficit").length} Low
                </span>
                <span className="inline-flex items-center gap-1 rounded-md bg-[#E8F5F1] border border-[#4C9F80]/25 px-2 py-0.5 text-[11px] font-bold text-[#2D7A5D]">
                  {facilityStockBalance.filter((f) => f.status === "surplus").length} Good
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Deficit Stations */}
              <div className="rounded-xl border border-[#D9826B]/30 bg-[#FBE9E3]/20 p-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-black uppercase tracking-wider text-[#8F3F2B]">
                    Low Stock
                  </p>
                  <span className="text-[11px] font-semibold text-[#D9826B]">
                    Restock needed
                  </span>
                </div>
                <div className="mt-2.5 space-y-2">
                  {facilityStockBalance.filter((f) => f.status === "deficit").length === 0 ? (
                    <p className="py-4 text-center text-xs font-medium text-[#5B7077]">
                      No centers low on stock.
                    </p>
                  ) : (
                    facilityStockBalance
                      .filter((f) => f.status === "deficit")
                      .map((fac) => (
                        <div
                          key={fac.facilityId}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#D9826B]/30 bg-white p-3 shadow-2xs"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1B2B30] truncate">{fac.facilityName}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#5B7077]">
                              <span>Stock: <strong className="font-bold text-[#8F3F2B]">{formatNumber(fac.currentStock)}</strong></span>
                              <span className="text-[#CFDDE0]">•</span>
                              <span>Expected Need: <strong className="text-[#1B2B30]">~{formatNumber(fac.monthlyDemand)}/mo</strong></span>
                              <span className="text-[#CFDDE0]">•</span>
                              <span>Stock Left: <strong className="text-[#1B2B30]">{fac.coverageMonths ?? "—"} mo</strong></span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="rounded-md bg-[#FBE9E3] px-2 py-1 text-xs font-black text-[#8F3F2B]">
                              -{formatNumber(fac.deficitUnits)} needed
                            </span>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              </div>

              {/* Surplus Stations */}
              <div className="rounded-xl border border-[#4C9F80]/30 bg-[#E8F5F1]/20 p-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-black uppercase tracking-wider text-[#2D7A5D]">
                    Good Stock
                  </p>
                  <span className="text-[11px] font-semibold text-[#2D7A5D]">
                    &gt; 2.5 mos left
                  </span>
                </div>
                <div className="mt-2.5 space-y-2">
                  {facilityStockBalance.filter((f) => f.status === "surplus").length === 0 ? (
                    <p className="py-4 text-center text-xs font-medium text-[#5B7077]">
                      No centers above 2.5 months.
                    </p>
                  ) : (
                    facilityStockBalance
                      .filter((f) => f.status === "surplus")
                      .map((fac) => (
                        <div
                          key={fac.facilityId}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#4C9F80]/30 bg-white p-3 shadow-2xs"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1B2B30] truncate">{fac.facilityName}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#5B7077]">
                              <span>Stock: <strong className="font-bold text-[#2D7A5D]">{formatNumber(fac.currentStock)}</strong></span>
                              <span className="text-[#CFDDE0]">•</span>
                              <span>Expected Need: <strong className="text-[#1B2B30]">~{formatNumber(fac.monthlyDemand)}/mo</strong></span>
                              <span className="text-[#CFDDE0]">•</span>
                              <span>Stock Left: <strong className="text-[#1B2B30]">{fac.coverageMonths ?? "—"} mo</strong></span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="rounded-md bg-[#E8F5F1] px-2 py-1 text-xs font-black text-[#2D7A5D]">
                              +{formatNumber(fac.surplusUnits)} extra
                            </span>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 5. Bottom Medicine Trends Table */}
        <section>
          <MedicineTrendTable
            rows={allTrendingMedicines}
            selectedMedicineId={selectedMedicineId}
            isCho={!isBhw}
            targetIsChoFacility={targetIsChoFacility}
            onSelectMedicine={(medId) => {
              setSelectedMedicineId(medId);
              setSelectionMode("medicine");
            }}
          />
        </section>
      </div>
    </AdminShell>
  );
}
