import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import ModalContainerContext from "@frontend/context/ModalContainerContext";
import { useAuth } from "@frontend/context/useAuth";
import { downloadExportFile } from "@frontend/services/downloadManager";
import { supabase } from "../client/supabase";
import { saveSnapshot, getSnapshot, STORAGE_KEYS } from "../database/snapshotStore";
import { getSqliteDb, isTauriEnvironment } from "../database/sqliteClient";
import { isCurrentNetworkOnline } from "../sync/networkStatus";
import { isConnectivityError } from "../client/networkErrorUtils";
import {
  createOfflineInsertPayload,
  enqueueMutation,
  getProtectedOutboxRecordIds,
} from "../sync/outboxQueue";
import { computeAdc, computeReorderQty } from "@shared/utils/demandUtils";
import {
  buildInventoryMedicineRows,
  buildInventoryRowSearchText,
  calculateDynamicThreshold,
  computeConfirmedReturnedLotsByMedicine,
  computeProgramReservations,
  createEmptyPoItem,
  emptyPoReceiptForm,
  normalizePoNumber,
  daysUntilExpiry,
  emptyInventoryForm,
  formatDateTime,
  getExpiredDays,
  getExpiryStatus,
  getMedicineName,
  getStockStatus,
  isCommercialInventoryRow,
  isDisposedLot,
  isLotExpired,
  isLotNumberUsedInPo,
  isReturnedLot,
  isStrictlyFutureDate,
  mergeRemoteInventoryMetadata,
  normalizeLotNumber,
  pageSize,
  sortInventoryRows,
} from "@shared/utils/inventoryUtils";
import { fetchOtherPrograms } from "./otherProgramsService";
import { fetchStockReturns } from "./stockReturnsService";
import { isChoFacility } from "@shared/utils/facilityUtils";
import { createVisibilityCoalescedRefresher } from "@shared/utils/realtimeRefreshUtils";

const STORAGE_PREFIX = "prds-inventory:";

const STOCK_PARAM_MAP = {
  low: "LOW",
  critical: "CRITICAL",
  expiring: "EXPIRING",
};

const readStored = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

function hydrateInventoryBatchRows(rows = [], facData = [], medData = [], thresholdMap = null) {
  const facById = new Map((facData || []).map((f) => [f.id, f]));
  const medById = new Map((medData || []).map((m) => [m.id, m]));
  return (rows || []).map((item) => ({
    ...item,
    threshold: thresholdMap
      ? (thresholdMap.get(`${item.facility_id}:${item.medicine_id}`) ?? item.threshold ?? 0)
      : (item.threshold ?? 0),
    facility: item.facility || (item.facility_id ? facById.get(item.facility_id) || null : null),
    medicine: item.medicine || (item.medicine_id ? medById.get(item.medicine_id) || null : null),
    origin_facility:
      item.origin_facility ||
      (item.origin_facility_id ? facById.get(item.origin_facility_id) || null : null),
  }));
}

export function useInventoryData({ isBhw = false }) {
  const location = useLocation();
  const modalContext = useContext(ModalContainerContext);
  const isViewActive = modalContext?.isViewActive ?? true;
  const { profile } = useAuth();
  const canManage = profile?.role === "PHARMA_I" || profile?.role === "PHARMA_II";
  const ownFacilityId = profile?.facility_id || null;

  const [facilities, setFacilities] = useState(() => getSnapshot(STORAGE_KEYS.FACILITIES, []));
  const [medicines, setMedicines] = useState(() => getSnapshot(STORAGE_KEYS.MEDICINES, []));
  const [inventory, setInventory] = useState(() =>
    hydrateInventoryBatchRows(
      getSnapshot(STORAGE_KEYS.INVENTORY, []),
      getSnapshot(STORAGE_KEYS.FACILITIES, []),
      getSnapshot(STORAGE_KEYS.MEDICINES, []),
      null
    )
  );
  const [suppliers, setSuppliers] = useState(() => getSnapshot(STORAGE_KEYS.SUPPLIERS, []));
  const [dispensingSummary, setDispensingSummary] = useState(() => getSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, []));
  const [otherPrograms, setOtherPrograms] = useState(() => getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []));
  const [stockReturns, setStockReturns] = useState(() => getSnapshot(STORAGE_KEYS.STOCK_RETURNS, []));

  useEffect(() => {
    const handleProgramsChanged = () => {
      setOtherPrograms(getSnapshot(STORAGE_KEYS.OTHER_PROGRAMS, []));
    };
    window.addEventListener("prds:other-programs-changed", handleProgramsChanged);
    fetchOtherPrograms()
      .then((progs) => {
        if (progs && progs.length > 0) {
          setOtherPrograms(progs);
        }
      })
      .catch(() => {});
    return () => window.removeEventListener("prds:other-programs-changed", handleProgramsChanged);
  }, []);

  useEffect(() => {
    if (isBhw) return undefined;
    const loadReturns = () => {
      fetchStockReturns()
        .then((rows) => {
          if (Array.isArray(rows)) {
            setStockReturns(rows);
          }
        })
        .catch(() => {});
    };
    const handleReturnsChanged = () => {
      setStockReturns(getSnapshot(STORAGE_KEYS.STOCK_RETURNS, []));
      loadReturns();
    };
    window.addEventListener("prds:stock-returns-changed", handleReturnsChanged);
    loadReturns();
    return () => window.removeEventListener("prds:stock-returns-changed", handleReturnsChanged);
  }, [isBhw]);
  const [searchTerm, setSearchTerm] = useState(
    () => readStored(`${STORAGE_PREFIX}${profile?.id}:search`) || ""
  );
  const [facilityFilter, setFacilityFilter] = useState(() => {
    if (location.state?.facilityFilter && location.state.facilityFilter !== "ALL") {
      return location.state.facilityFilter;
    }
    const facilityParam = new URLSearchParams(location.search).get("facility");
    if (facilityParam && facilityParam !== "ALL") {
      return facilityParam;
    }
    if (isBhw) {
      return profile?.facility_id || "";
    }
    const stored = readStored(`${STORAGE_PREFIX}${profile?.id}:facility`);
    if (stored && stored !== "ALL") {
      return stored;
    }
    return ownFacilityId || "";
  });
  const [stockFilter, setStockFilter] = useState(() => {
    if (location.state?.stockFilter) {
      return location.state.stockFilter;
    }
    const stockParam = new URLSearchParams(location.search).get("stock");
    if (stockParam && STOCK_PARAM_MAP[stockParam]) {
      return STOCK_PARAM_MAP[stockParam];
    }
    return readStored(`${STORAGE_PREFIX}${profile?.id}:stock`) || "ALL";
  });
  const [inventoryTab, setInventoryTab] = useState(() => {
    const tabParam = new URLSearchParams(location.search).get("tab");
    if (tabParam && ["EXPIRED", "DISPENSABLE", "RETURNED"].includes(tabParam.toUpperCase())) {
      return tabParam.toUpperCase();
    }
    const stored = readStored(`${STORAGE_PREFIX}${profile?.id}:tab`);
    if (stored && ["EXPIRED", "DISPENSABLE", "RETURNED"].includes(stored.toUpperCase())) {
      return stored.toUpperCase();
    }
    return "DISPENSABLE";
  });
  const [inventorySort, setInventorySort] = useState({ key: "medicine", direction: "ASC" });
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(() => {
    const cachedInv = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    return cachedInv.length === 0;
  });
  const [isSaving, setIsSaving] = useState(false);
  const [inventoryError, setInventoryError] = useState("");
  const [modalMode, setModalMode] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [formValues, setFormValues] = useState(emptyInventoryForm);
  const formSnapshotRef = useRef(null);
  const inFlightThresholdUpdates = useRef(new Map());

  const EDITABLE_FIELDS = [
    "facility_id",
    "medicine_id",
    "brand_name",
    "supplier_name",
    "supplier_address",
    "supplier_contact",
    "quantity",
    "threshold",
    "batch_number",
    "po_number",
    "unit_cost",
    "date_received",
    "expiration_date",
  ];

  const formHasChanges = () => {
    const snapshot = formSnapshotRef.current;
    if (!snapshot) {
      return true;
    }

    return EDITABLE_FIELDS.some(
      (field) => String(formValues[field] ?? "") !== String(snapshot[field] ?? "")
    );
  };

  const today = useMemo(() => formatDateTime(new Date()), []);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${profile?.id}:search`, searchTerm);
    } catch {
      // Storage unavailable (e.g. private mode) — ignore.
    }
  }, [profile?.id, searchTerm]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${profile?.id}:facility`, facilityFilter);
    } catch {
      // Storage unavailable (e.g. private mode) — ignore.
    }
  }, [profile?.id, facilityFilter]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${profile?.id}:stock`, stockFilter);
    } catch {
      // Storage unavailable (e.g. private mode) — ignore.
    }
  }, [profile?.id, stockFilter]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${profile?.id}:tab`, inventoryTab);
    } catch {
      // Storage unavailable (e.g. private mode) — ignore.
    }
  }, [profile?.id, inventoryTab]);

  const defaultFacilityId = useMemo(() => {
    return (
      ownFacilityId ||
      facilities.find((f) => isChoFacility(f))?.id ||
      facilities[0]?.id ||
      null
    );
  }, [ownFacilityId, facilities]);

  // Keep facilityFilter synced with a valid health facility if it is currently unset or "ALL"
  useEffect(() => {
    if (!isBhw && (!facilityFilter || facilityFilter === "ALL") && defaultFacilityId) {
      const timer = setTimeout(() => {
        setFacilityFilter(defaultFacilityId);
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isBhw, facilityFilter, defaultFacilityId]);

  const activeFacilityId = useMemo(() => {
    if (facilityFilter && facilityFilter !== "ALL") {
      return facilityFilter;
    }
    return defaultFacilityId;
  }, [facilityFilter, defaultFacilityId]);

  const viewingOwnFacility = Boolean(
    (facilityFilter && facilityFilter === ownFacilityId) ||
    (!facilityFilter && defaultFacilityId === ownFacilityId)
  );

  const scopeInventory = useMemo(() => {
    // Include both procurement stock and confirmed restocked returns in inventory
    const baseLots = inventory;

    if (isBhw) {
      return ownFacilityId
        ? baseLots.filter((item) => item.facility_id === ownFacilityId)
        : [];
    }

    // On Expired Stocks tab, show all quarantined expired stocks across facilities for condemnation tracking
    if (inventoryTab === "EXPIRED") {
      return baseLots;
    }

    // For CHO Pharmacist: Filter by selected health center (default to CHO Naga)
    const targetId = activeFacilityId;
    if (targetId) {
      return baseLots.filter((item) => item.facility_id === targetId);
    }

    return baseLots;
  }, [inventory, isBhw, ownFacilityId, activeFacilityId, inventoryTab]);

  const selectedFacility = useMemo(() => {
    const targetId = activeFacilityId;
    if (!targetId) return null;
    return facilities.find((facility) => facility.id === targetId) || null;
  }, [facilities, activeFacilityId]);

  // Partition scope inventory into dispensable and expired quarantined commercial lots
  const dispensableLots = useMemo(() => {
    return scopeInventory.filter((lot) => !isLotExpired(lot) && !isDisposedLot(lot));
  }, [scopeInventory]);

  const expiredLots = useMemo(() => {
    return scopeInventory.filter(
      (lot) => isLotExpired(lot) && Number(lot.quantity || 0) > 0 && !isDisposedLot(lot)
    );
  }, [scopeInventory]);

  const returnedLots = useMemo(() => {
    const rawReturned = inventory.filter(
      (item) => isReturnedLot(item) && !isLotExpired(item) && !isDisposedLot(item) && Number(item.quantity || 0) > 0
    );

    if (isBhw) {
      return ownFacilityId
        ? rawReturned.filter((item) => item.facility_id === ownFacilityId || item.origin_facility_id === ownFacilityId)
        : [];
    }

    const targetFilter = activeFacilityId;

    if (targetFilter) {
      return rawReturned.filter(
        (item) => item.facility_id === targetFilter || item.origin_facility_id === targetFilter
      );
    }

    return rawReturned;
  }, [inventory, isBhw, ownFacilityId, activeFacilityId]);

  const isViewingCho = useMemo(() => {
    if (isBhw) return false;
    const currentFac =
      selectedFacility ||
      facilities.find((f) => f.id === activeFacilityId) ||
      activeFacilityId;
    return !currentFac || isChoFacility(currentFac);
  }, [isBhw, selectedFacility, facilities, activeFacilityId]);

  const { reservedByMedicine, reservationsByMedicine } = useMemo(() => {
    if (!isViewingCho) {
      return { reservedByMedicine: new Map(), reservationsByMedicine: new Map() };
    }
    return computeProgramReservations(otherPrograms);
  }, [otherPrograms, isViewingCho]);

  const returnedLotsByMedicine = useMemo(() => {
    if (!isViewingCho) {
      return new Map();
    }
    return computeConfirmedReturnedLotsByMedicine(stockReturns, {
      facilities,
      medicines,
      choFacilityId: activeFacilityId,
    });
  }, [stockReturns, facilities, medicines, activeFacilityId, isViewingCho]);

  // Grouped medicine rows for dispensable stock (with reservations deducted from available stock)
  const groupedDispensableInventory = useMemo(
    () =>
      buildInventoryMedicineRows(dispensableLots, {
        reservedByMedicine,
        reservationsByMedicine,
        returnedLotsByMedicine,
      }),
    [dispensableLots, reservedByMedicine, reservationsByMedicine, returnedLotsByMedicine]
  );

  // Grouped medicine rows for expired stock (expired batches cannot be allocated to programs)
  const groupedExpiredInventory = useMemo(
    () => buildInventoryMedicineRows(expiredLots),
    [expiredLots]
  );

  // Grouped medicine rows for returned stock
  const groupedReturnedInventory = useMemo(
    () => buildInventoryMedicineRows(returnedLots, { reservedByMedicine, reservationsByMedicine }),
    [returnedLots, reservedByMedicine, reservationsByMedicine]
  );

  // Active grouped inventory based on selected tab
  const groupedInventory = useMemo(() => {
    if (inventoryTab === "EXPIRED") return groupedExpiredInventory;
    if (inventoryTab === "RETURNED") return groupedReturnedInventory;
    return groupedDispensableInventory;
  }, [inventoryTab, groupedExpiredInventory, groupedReturnedInventory, groupedDispensableInventory]);

  const dispensableItemCount = groupedDispensableInventory.length;
  const expiredItemCount = groupedExpiredInventory.length;
  const returnedItemCount = groupedReturnedInventory.length;

  const ownFacilityName =
    profile?.facility_name ||
    facilities.find((facility) => facility.id === ownFacilityId)?.facility_name ||
    "Your facility";

  // Summary metrics for Dispensable Stock tab
  const summary = useMemo(() => {
    return groupedDispensableInventory.reduce(
      (counts, item) => {
        const status = getStockStatus(item).key;
        const expiryStatus = getExpiryStatus(item).key;

        counts.totalItems += 1;
        counts.stockedOut += status === "CRITICAL" && Number(item.quantity) === 0 ? 1 : 0;
        counts.critical += status === "CRITICAL" ? 1 : 0;
        counts.low += status === "LOW" ? 1 : 0;
        counts.expired += 0;
        counts.expiring += expiryStatus === "EXPIRING" ? 1 : 0;

        return counts;
      },
      { totalItems: 0, stockedOut: 0, critical: 0, low: 0, expired: 0, expiring: 0 }
    );
  }, [groupedDispensableInventory]);

  // Dedicated metrics for Expired Stocks tab
  const expiredSummary = useMemo(() => {
    const totalItems = groupedExpiredInventory.length;
    let totalUnits = 0;
    let totalLossValue = 0;
    let oldestExpiredDays = 0;
    const facilityIds = new Set();

    expiredLots.forEach((lot) => {
      const qty = Number(lot.quantity || 0);
      const unitCost = Number(lot.unit_cost || lot.medicine?.unit_cost || 0);
      totalUnits += qty;
      totalLossValue += qty * unitCost;
      if (lot.facility_id) facilityIds.add(lot.facility_id);
      const daysPast = getExpiredDays(lot.expiration_date);
      if (daysPast > oldestExpiredDays) oldestExpiredDays = daysPast;
    });

    const disposedLots = scopeInventory.filter((lot) => isDisposedLot(lot));
    const disposedUnits = disposedLots.reduce(
      (sum, lot) => sum + Number(lot.disposed_quantity || lot.quantity || 0),
      0
    );

    return {
      totalItems,
      totalUnits,
      totalLots: expiredLots.length,
      affectedFacilities: facilityIds.size,
      oldestExpiredDays,
      disposedLotsCount: disposedLots.length,
      disposedUnits,
      totalLossValue: isBhw ? 0 : totalLossValue,
      status: totalItems > 0 ? "Awaiting Disposal" : "All Clear",
    };
  }, [groupedExpiredInventory, expiredLots, scopeInventory, isBhw]);

  // Dedicated metrics for Returned Stock Inventory tab
  const returnedSummary = useMemo(() => {
    const totalItems = groupedReturnedInventory.length;
    let totalUnits = 0;
    let totalValue = 0;

    returnedLots.forEach((lot) => {
      const qty = Number(lot.quantity || 0);
      const unitCost = Number(lot.unit_cost || lot.medicine?.unit_cost || 0);
      totalUnits += qty;
      totalValue += qty * unitCost;
    });

    return {
      totalItems,
      totalUnits,
      totalLots: returnedLots.length,
      totalValue: isBhw ? 0 : totalValue,
      status: "Available for Dispensing",
    };
  }, [groupedReturnedInventory, returnedLots, isBhw]);

  const returnsSummary = returnedSummary;

  const facilityOptions = useMemo(() => {
    return [...facilities].sort((first, second) => {
      const firstIsOwn = first.id === ownFacilityId;
      const secondIsOwn = second.id === ownFacilityId;

      if (firstIsOwn !== secondIsOwn) {
        return firstIsOwn ? -1 : 1;
      }

      return first.facility_name.localeCompare(second.facility_name);
    });
  }, [facilities, ownFacilityId]);

  const consumptionByMedicine = useMemo(() => {
    const targetFacilityId = isBhw ? ownFacilityId : activeFacilityId;
    const scopeIds = targetFacilityId ? new Set([targetFacilityId]) : null;
    const rows = scopeIds
      ? dispensingSummary.filter((row) => scopeIds.has(row.facility_id))
      : dispensingSummary;

    const rowsByMedicine = {};
    rows.forEach((row) => {
      (rowsByMedicine[row.medicine_id] ||= []).push(row);
    });

    const map = {};
    Object.entries(rowsByMedicine).forEach(([medicineId, medicineRows]) => {
      map[medicineId] = computeAdc(medicineRows);
    });

    return map;
  }, [dispensingSummary, activeFacilityId, isBhw, ownFacilityId]);

  const reorderQtyByItemId = useMemo(() => {
    const map = {};
    groupedInventory.forEach((item) => {
      const adc = consumptionByMedicine[item.medicine_id];
      const reorderQty = adc != null ? computeReorderQty(item.quantity, adc) : 0;
      if (reorderQty > 0) {
        map[item.id] = reorderQty;
      }
    });
    return map;
  }, [groupedInventory, consumptionByMedicine]);

  const preFilteredInventory = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    if (!normalizedSearch) return groupedInventory;

    return groupedInventory.filter((item) => {
      const searchableText = item._searchText ?? buildInventoryRowSearchText(item);
      return searchableText.includes(normalizedSearch);
    });
  }, [groupedInventory, searchTerm]);

  const filteredInventory = useMemo(() => {
    return preFilteredInventory.filter((item) => {
      if (stockFilter === "REORDER") {
        return reorderQtyByItemId[item.id] != null;
      }

      const status = getStockStatus(item).key;
      const expiryStatus = getExpiryStatus(item).key;

      return (
        stockFilter === "ALL" ||
        (stockFilter === "EXPIRING"
          ? expiryStatus === "EXPIRED" || expiryStatus === "EXPIRING"
          : status === stockFilter)
      );
    });
  }, [preFilteredInventory, stockFilter, reorderQtyByItemId]);

  const sortedInventory = useMemo(() => {
    return sortInventoryRows(filteredInventory, inventorySort);
  }, [filteredInventory, inventorySort]);

  const paginatedInventory = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return sortedInventory.slice(startIndex, startIndex + pageSize);
  }, [currentPage, sortedInventory]);

  const totalPages = Math.max(1, Math.ceil(sortedInventory.length / pageSize));

  const hasActiveFilters = useMemo(() => {
    return (
      searchTerm.trim() !== "" ||
      stockFilter !== "ALL" ||
      (!isBhw && inventoryTab !== "EXPIRED" && Boolean(activeFacilityId) && activeFacilityId !== defaultFacilityId)
    );
  }, [searchTerm, stockFilter, activeFacilityId, isBhw, inventoryTab, defaultFacilityId]);

  const loadInventory = useCallback(async (silent = false) => {
    const cachedInv = getSnapshot(STORAGE_KEYS.INVENTORY, []);
    if (!silent && cachedInv.length === 0) {
      setIsLoading(true);
    }
    setInventoryError("");

    // If completely offline, use local cached snapshot / SQLite and reconcile confirmed returns
    if (!isCurrentNetworkOnline()) {
      let offlineInv = getSnapshot(STORAGE_KEYS.INVENTORY, []);
      let facData = getSnapshot(STORAGE_KEYS.FACILITIES, []);
      let medData = getSnapshot(STORAGE_KEYS.MEDICINES, []);
      let offlineThresholdMap = new Map((getSnapshot(STORAGE_KEYS.THRESHOLDS, []) || []).map((fmt) => [`${fmt.facility_id}:${fmt.medicine_id}`, Number(fmt.threshold || 0)]));
      if (isTauriEnvironment()) {
        try {
          const db = await getSqliteDb();
          const localInv = await db.select("SELECT * FROM inventory");
          if (localInv && localInv.length > 0) {
            offlineInv = localInv;
          }
          if (facData.length === 0) {
            facData = await db.select("SELECT * FROM facilities");
          }
          if (medData.length === 0) {
            medData = await db.select("SELECT * FROM medicines");
          }
          const fmtRows = await db.select(
            "SELECT facility_id, medicine_id, threshold FROM facility_medicine_thresholds"
          );
          for (const fmt of fmtRows || []) {
            offlineThresholdMap.set(`${fmt.facility_id}:${fmt.medicine_id}`, Number(fmt.threshold || 0));
          }
        } catch {
          // SQLite fallback hydration error — proceed with already loaded local rows.
        }
      }
      const hydratedOfflineInv = hydrateInventoryBatchRows(
        offlineInv,
        facData,
        medData,
        offlineThresholdMap
      ).filter(isCommercialInventoryRow);
      setInventory(hydratedOfflineInv);
      saveSnapshot(STORAGE_KEYS.INVENTORY, hydratedOfflineInv);
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("prds:inventory-updated-by-module"));
      }
      setIsLoading(false);
      return;
    }

    try {
      const fetchInventorySafely = async () => {
        let result = await supabase
          .from("inventory")
          .select(`
            id,
            facility_id,
            medicine_id,
            quantity,
            batch_number,
            po_number,
            unit_cost,
            brand_name,
            supplier_name,
            supplier_address,
            supplier_contact,
            origin_facility_id,
            intake_type,
            return_reason,
            status,
            disposed_at,
            disposal_method,
            disposed_by,
            disposed_quantity,
            date_received,
            expiration_date,
            updated_at,
            facility:facilities!inventory_facility_id_fkey(id, facility_name, facility_code),
            medicine:medicines(id, generic_name, dosage, unit_of_measure, categories)
          `)
          .order("updated_at", { ascending: false });

        if (
          result.error &&
          (result.error.code === "42703" ||
            result.error.code === "PGRST204" ||
            String(result.error.message || "").toLowerCase().includes("does not exist") ||
            String(result.error.message || "").toLowerCase().includes("column"))
        ) {
          result = await supabase
            .from("inventory")
            .select(`
              id,
              facility_id,
              medicine_id,
              quantity,
              batch_number,
              date_received,
              expiration_date,
              updated_at,
              facility:facilities!inventory_facility_id_fkey(id, facility_name, facility_code),
              medicine:medicines(id, generic_name, dosage, unit_of_measure, categories)
            `)
            .order("updated_at", { ascending: false });
        }

        let localLotMap = new Map();
        let localBatchKeyMap = new Map();
        let localRows = [];
        let sqliteDb = null;
        if (isTauriEnvironment()) {
          try {
            sqliteDb = await getSqliteDb();
            localRows = await sqliteDb.select(
              "SELECT id, facility_id, medicine_id, batch_number, po_number, unit_cost, origin_facility_id, intake_type, return_reason, status, brand_name, supplier_name, supplier_address, supplier_contact, disposed_at, disposal_method, disposed_by, disposed_quantity, quantity, date_received, expiration_date FROM inventory"
            );
            for (const r of localRows || []) {
              if (r.id) localLotMap.set(r.id, r);
              const bKey = `${r.facility_id || ""}:${r.medicine_id || ""}:${normalizeLotNumber(r.batch_number)}`;
              localBatchKeyMap.set(bKey, r);
            }
          } catch (err) {
            console.warn("Could not query local SQLite inventory:", err);
          }
        }

        if (result.data) {
          const driftedSqliteRows = [];
          const remoteRows = result.data.map((item) => {
            const bKey = `${item.facility_id || ""}:${item.medicine_id || ""}:${normalizeLotNumber(item.batch_number)}`;
            const localById = localLotMap.get(item.id);
            const local = localById || localBatchKeyMap.get(bKey);
            const merged = {
              ...item,
              ...mergeRemoteInventoryMetadata(item, local),
            };
            if (
              sqliteDb &&
              localById &&
              ((localById.origin_facility_id || null) !== (merged.origin_facility_id || null) ||
                (localById.intake_type || "PROCUREMENT") !== (merged.intake_type || "PROCUREMENT"))
            ) {
              driftedSqliteRows.push({
                id: item.id,
                origin_facility_id: merged.origin_facility_id ?? null,
                intake_type: merged.intake_type || "PROCUREMENT",
              });
            }
            return merged;
          });

          if (sqliteDb && driftedSqliteRows.length > 0) {
            for (const row of driftedSqliteRows) {
              try {
                await sqliteDb.execute(
                  "UPDATE inventory SET origin_facility_id = ?, intake_type = ? WHERE id = ?",
                  [row.origin_facility_id, row.intake_type, row.id]
                );
              } catch {
                // Non-fatal: SQLite cache will refresh on next background sync
              }
            }
          }

          const remoteIds = new Set(remoteRows.map((r) => r.id));
          const protectedIds = await getProtectedOutboxRecordIds(profile?.id);
          // Only re-attach local SQLite rows that are still awaiting outbox sync so server-deleted
          // or replaced rows are not resurrected from stale local state.
          const missingLocalRows = (localRows || []).filter(
            (r) => r?.id && !remoteIds.has(r.id) && !isDisposedLot(r) && protectedIds.has(String(r.id))
          );

          result.data = [...remoteRows, ...missingLocalRows];
        } else if (localRows.length > 0) {
          result.data = localRows.filter((r) => !isDisposedLot(r));
        }

        return result;
      };

      const [
        inventoryResult,
        facilitiesResult,
        medicinesResult,
        dispensingResult,
        thresholdsResult,
      ] = await Promise.all([
        fetchInventorySafely(),
        supabase
          .from("facilities")
          .select("id, facility_name, facility_code, facility_type, connectivity_mode")
          .eq("status", "ACTIVE")
          .order("facility_name", { ascending: true }),
        supabase
          .from("medicines")
          .select("id, generic_name, dosage, unit_of_measure, categories")
          .order("generic_name", { ascending: true }),
        supabase
          .from("monthly_dispensing_summary")
          .select("facility_id, medicine_id, month, total_dispensed"),
        supabase
          .from("facility_medicine_thresholds")
          .select("id, facility_id, medicine_id, threshold, is_custom"),
      ]);

      let facData = facilitiesResult.data || [];
      let medData = medicinesResult.data || [];
      let rawInvData = inventoryResult.data || [];

      const thresholdMap = new Map();
      (thresholdsResult?.data || []).forEach((t) => {
        if (t.facility_id && t.medicine_id) {
          thresholdMap.set(`${t.facility_id}:${t.medicine_id}`, Number(t.threshold || 0));
        }
      });

      if (isTauriEnvironment()) {
        try {
          const db = await getSqliteDb();
          if (facData.length === 0) facData = await db.select("SELECT * FROM facilities");
          if (medData.length === 0) medData = await db.select("SELECT * FROM medicines");
          if (rawInvData.length === 0) rawInvData = await db.select("SELECT * FROM inventory");

          const localThresholdRows = await db.select(
            "SELECT facility_id, medicine_id, threshold FROM facility_medicine_thresholds"
          );
          for (const lt of localThresholdRows || []) {
            const key = `${lt.facility_id}:${lt.medicine_id}`;
            if (!thresholdMap.has(key)) {
              thresholdMap.set(key, Number(lt.threshold || 0));
            }
          }

          if (thresholdsResult?.data && thresholdsResult.data.length > 0) {
            for (const t of thresholdsResult.data) {
              await db.execute(
                `INSERT INTO facility_medicine_thresholds (id, facility_id, medicine_id, threshold, is_custom, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT(facility_id, medicine_id) DO UPDATE SET threshold = excluded.threshold, is_custom = excluded.is_custom, updated_at = excluded.updated_at`,
                [t.id || crypto.randomUUID(), t.facility_id, t.medicine_id, t.threshold, t.is_custom ? 1 : 0, new Date().toISOString()]
              );
            }
          }
        } catch (dbErr) {
          console.warn("Could not query or sync local SQLite thresholds:", dbErr);
        }
      }

      const invData = hydrateInventoryBatchRows(
        rawInvData,
        facData,
        medData,
        thresholdMap
      ).filter(isCommercialInventoryRow);

      const supData = [];
      const dispData = dispensingResult.data || [];

      setInventory(invData);
      setFacilities(facData);
      setMedicines(medData);
      setSuppliers(supData);
      setDispensingSummary(dispData);

      // Save to local snapshot store for instant offline access!
      saveSnapshot(STORAGE_KEYS.INVENTORY, invData);
      saveSnapshot(STORAGE_KEYS.FACILITIES, facData);
      saveSnapshot(STORAGE_KEYS.MEDICINES, medData);
      saveSnapshot(STORAGE_KEYS.SUPPLIERS, supData);
      saveSnapshot(STORAGE_KEYS.DISPENSING_SUMMARY, dispData);
      if (thresholdsResult?.data && thresholdsResult.data.length > 0) {
        saveSnapshot(STORAGE_KEYS.THRESHOLDS, thresholdsResult.data);
      }
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("prds:inventory-updated-by-module"));
      }

      setFacilityFilter((currentFilter) => {
        if (currentFilter === "ALL") {
          return "ALL";
        }
        if (facData.some((facility) => facility.id === currentFilter)) {
          return currentFilter;
        }

        return (
          facData.find((facility) => facility.id === ownFacilityId)?.id ||
          facData[0]?.id ||
          ""
        );
      });
    } catch (err) {
      console.warn("Network error during loadInventory, using cached snapshot:", err);
    } finally {
      setIsLoading(false);
    }
  }, [ownFacilityId, profile?.id]);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      loadInventory();
    }, 0);

    return () => window.clearTimeout(timerId);
  }, [loadInventory]);

  const inventoryRefresherRef = useRef(null);
  const isViewActiveRef = useRef(isViewActive);

  useEffect(() => {
    const refresher = createVisibilityCoalescedRefresher({
      onRefresh: () => {
        loadInventory(true);
      },
      delayMs: 350,
    });
    refresher.setActive(isViewActiveRef.current);
    inventoryRefresherRef.current = refresher;

    const handleInventoryChange = () => {
      refresher.schedule();
    };
    window.addEventListener("prds:inventory-changed", handleInventoryChange);
    window.addEventListener("prds:stock-returns-changed", handleInventoryChange);
    window.addEventListener("prds:medicines-changed", handleInventoryChange);
    window.addEventListener("prds:facilities-changed", handleInventoryChange);

    const channel = supabase
      .channel("inventory-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventory" },
        () => {
          refresher.schedule();
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("prds:inventory-changed", handleInventoryChange);
      window.removeEventListener("prds:stock-returns-changed", handleInventoryChange);
      window.removeEventListener("prds:medicines-changed", handleInventoryChange);
      window.removeEventListener("prds:facilities-changed", handleInventoryChange);
      supabase.removeChannel(channel);
      refresher.dispose();
      if (inventoryRefresherRef.current === refresher) {
        inventoryRefresherRef.current = null;
      }
    };
  }, [loadInventory]);

  useEffect(() => {
    isViewActiveRef.current = isViewActive;
    inventoryRefresherRef.current?.setActive(isViewActive);
  }, [isViewActive]);

  const openCreateModal = (_defaultIntakeType = "PROCUREMENT", preselectedMedicineId = "") => {
    setSelectedItem(null);
    const initialItem = createEmptyPoItem();
    if (preselectedMedicineId) {
      initialItem.medicine_id = preselectedMedicineId;
      const adc = consumptionByMedicine[preselectedMedicineId];
      initialItem.threshold = String(calculateDynamicThreshold({ adc, quantity: 0 }));
      initialItem.is_threshold_custom = false;
    }
    const initialValues = {
      ...emptyPoReceiptForm,
      intake_type: "PROCUREMENT",
      facility_id: ownFacilityId || facilities[0]?.id || "",
      date_received: new Date().toISOString().slice(0, 10),
      items: [initialItem],
    };
    setFormValues(initialValues);
    formSnapshotRef.current = initialValues;
    setInventoryError("");
    setModalMode("create");
  };

  const handleSort = (key) => {
    setInventorySort((currentSort) =>
      currentSort.key === key
        ? { key, direction: currentSort.direction === "ASC" ? "DESC" : "ASC" }
        : { key, direction: "ASC" }
    );
    setCurrentPage(1);
  };

  const handleMedicineOrder = (direction) => {
    setInventorySort({ key: "medicine", direction });
    setCurrentPage(1);
  };

  const selectFacility = (facilityId) => {
    setFacilityFilter(facilityId);
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setSearchTerm("");
    setFacilityFilter(isBhw ? (ownFacilityId || "") : (defaultFacilityId || ""));
    setStockFilter("ALL");
    setCurrentPage(1);
  };

  const toggleStockFilter = (value) => {
    setStockFilter((currentFilter) => (currentFilter === value ? "ALL" : value));
    setCurrentPage(1);
  };

  const selectInventoryTab = (tab) => {
    const validTab = tab === "EXPIRED" ? "EXPIRED" : tab === "RETURNED" ? "RETURNED" : "DISPENSABLE";
    setInventoryTab(validTab);
    setStockFilter("ALL");
    setSearchTerm("");
    setCurrentPage(1);
  };

  const handleExportExcel = () => {
    if (inventoryTab === "RETURNED") {
      const headers = [
        "Medicine",
        "Brand",
        "Dosage",
        "Unit of Measurement",
        "Lot Number",
        "Return ID",
        "Returning Center",
        "Active Quantity",
        ...(!isBhw ? ["Unit Cost (PHP)", "Total Value (PHP)"] : []),
        "Expiration Date",
        "Status",
      ];

      const rows = sortedInventory.map((item) => {
        const unitCost = Number(item.unit_cost || item.medicine?.unit_cost || 0);
        const qty = Number(item.quantity || 0);
        const total = qty * unitCost;

        return [
          getMedicineName(item),
          item.brand_name || item.medicine?.brand_name || "",
          item.medicine?.dosage || "",
          item.medicine?.unit_of_measure || "",
          (item.lots || [item]).map((lot) => normalizeLotNumber(lot.batch_number)).filter(Boolean).join(" | "),
          (item.lots || [item]).map((lot) => lot.po_number).filter(Boolean).join(" | "),
          (item.lots || [item]).map((lot) => lot.origin_facility?.facility_name || lot.supplier_name || "").filter(Boolean).join(" | "),
          qty,
          ...(!isBhw ? [unitCost.toFixed(2), total.toFixed(2)] : []),
          item.expiration_date ? new Date(item.expiration_date).toISOString().slice(0, 10) : "",
          "Available for Dispensing",
        ];
      });

      downloadExportFile({
        filename: `PRDS-Returned-Stock-Inventory-${new Date().toISOString().slice(0, 10)}.xlsx`,
        headers,
        rows,
      });
      return;
    }

    if (inventoryTab === "EXPIRED") {
      const headers = [
        "Medicine",
        "Brand",
        "Unit of Measurement",
        "Lot Number",
        "Facility",
        ...(!isBhw ? ["Supplier"] : []),
        "Expired Quantity",
        ...(!isBhw ? ["Unit Cost (PHP)", "Estimated Loss (PHP)"] : []),
        "Date Expired",
        "Days Expired",
        "Disposal Status",
        "Last Updated",
      ];

      const rows = sortedInventory.map((item) => {
        const unitCost = Number(item.unit_cost ?? item.medicine?.unit_cost ?? 0);
        const qty = Number(item.quantity || 0);
        const loss = qty * unitCost;
        const days = daysUntilExpiry(item.expiration_date);
        const daysExpired = days !== null && days < 0 ? Math.abs(days) : 0;

        return [
          getMedicineName(item),
          item.brand_name || item.medicine?.brand_name || "",
          item.medicine?.unit_of_measure || "",
          (item.lots || [item]).map((lot) => normalizeLotNumber(lot.batch_number)).filter(Boolean).join(" | "),
          item.facility?.facility_name || "",
          ...(!isBhw ? [(item.lots || [item]).map((lot) => lot.supplier_name || lot.supplier?.supplier_name).filter(Boolean).join(" | ")] : []),
          qty,
          ...(!isBhw ? [unitCost.toFixed(2), loss.toFixed(2)] : []),
          item.expiration_date ? new Date(item.expiration_date).toISOString().slice(0, 10) : "",
          daysExpired,
          "Awaiting Disposal",
          item.updated_at ? new Date(item.updated_at).toLocaleDateString("en-US") : "",
        ];
      });

      downloadExportFile({
        filename: `expired-stocks-condemnation-${new Date().toISOString().slice(0, 10)}`,
        headers,
        rows,
        recordCount: rows.length,
      });
      return;
    }

    const headers = [
      "Medicine",
      "Brand",
      "Unit of Measurement",
      "Lot Number",
      "Facility",
      ...(!isBhw ? ["Supplier"] : []),
      "Quantity",
      "Threshold",
      "Status",
      "Est. Daily Consumption",
      "Days of Supply",
      "Expiration Date",
      "Last Updated",
    ];

    const rows = sortedInventory.map((item) => {
      const status = getStockStatus(item);
      const adc = consumptionByMedicine[item.medicine_id];
      const daysOfSupply = adc
        ? Math.floor(Number(item.quantity || 0) / adc)
        : "";

      return [
        getMedicineName(item),
        item.brand_name || item.medicine?.brand_name || "",
        item.medicine?.unit_of_measure || "",
        (item.lots || [item]).map((lot) => normalizeLotNumber(lot.batch_number)).filter(Boolean).join(" | "),
        item.facility?.facility_name || "",
        ...(!isBhw ? [(item.lots || [item]).map((lot) => lot.supplier_name || lot.supplier?.supplier_name).filter(Boolean).join(" | ")] : []),
        item.quantity,
        item.threshold,
        status.label,
        adc ? Math.round(adc * 30) : "",
        daysOfSupply !== "" && daysOfSupply !== null && daysOfSupply !== undefined ? daysOfSupply : "",
        item.expiration_date ? new Date(item.expiration_date).toISOString().slice(0, 10) : "",
        item.updated_at ? new Date(item.updated_at).toLocaleDateString("en-US") : "",
      ];
    });

    downloadExportFile({
      filename: `inventory-export-${new Date().toISOString().slice(0, 10)}`,
      headers,
      rows,
      recordCount: rows.length,
    });
  };

  const openItemModal = (item, mode) => {
    setSelectedItem(item);
    const initialValues = {
      facility_id: item.facility_id,
      medicine_id: item.medicine_id,
      brand_name: item.brand_name || "",
      supplier_name: item.supplier_name || item.supplier?.supplier_name || "",
      supplier_address: item.supplier_address || item.supplier?.address || "",
      supplier_contact: item.supplier_contact || item.supplier?.contact_number || "",
      origin_facility_id: null,
      intake_type: "PROCUREMENT",
      return_reason: null,
      quantity: String(item.quantity ?? ""),
      threshold: String(item.threshold ?? ""),
      batch_number: item.batch_number || "",
      po_number: item.po_number || "",
      unit_cost: item.unit_cost !== null && item.unit_cost !== undefined ? String(item.unit_cost) : "",
      date_received: item.date_received || "",
      expiration_date: item.expiration_date || "",
    };
    setFormValues(initialValues);
    formSnapshotRef.current = initialValues;
    setInventoryError("");
    setModalMode(mode);
  };

  const closeModal = () => {
    if (isSaving) {
      return;
    }

    setModalMode(null);
    setSelectedItem(null);
    setFormValues(emptyInventoryForm);
  };

  const handleFieldChange = (event) => {
    const { name, value } = event.target;
    setFormValues((currentValues) => ({
      ...currentValues,
      [name]: value,
    }));
  };

  const handlePoItemChange = (itemId, field, value) => {
    setFormValues((currentValues) => {
      const currentItems = currentValues.items || [];
      const updatedItems = currentItems.map((item) => {
        if (item.id !== itemId) return item;

        const nextItem = {
          ...item,
          [field]: value,
        };

        if (field === "medicine_id") {
          // Check if facility already has an established threshold for this medicine
          const existingInv = inventory.find(
            (inv) =>
              inv.facility_id === currentValues.facility_id &&
              inv.medicine_id === value &&
              Number(inv.threshold) > 0
          );
          if (existingInv) {
            nextItem.threshold = String(existingInv.threshold);
            nextItem.is_threshold_custom = true;
          } else if (!item.is_threshold_custom) {
            const adc = consumptionByMedicine[value];
            nextItem.threshold = String(
              calculateDynamicThreshold({ adc, quantity: item.quantity })
            );
            nextItem.is_threshold_custom = false;
          }
        } else if (field === "quantity") {
          if (!item.is_threshold_custom) {
            const existingInv = inventory.find(
              (inv) =>
                inv.facility_id === currentValues.facility_id &&
                inv.medicine_id === item.medicine_id &&
                Number(inv.threshold) > 0
            );
            if (existingInv) {
              nextItem.threshold = String(existingInv.threshold);
              nextItem.is_threshold_custom = true;
            } else {
              const adc = consumptionByMedicine[item.medicine_id];
              if (!adc || adc <= 0) {
                nextItem.threshold = String(
                  calculateDynamicThreshold({ adc: null, quantity: value })
                );
              }
            }
          }
        } else if (field === "threshold") {
          nextItem.is_threshold_custom = true;
        } else if (field === "threshold_reset") {
          const adc = consumptionByMedicine[item.medicine_id];
          nextItem.threshold = String(
            calculateDynamicThreshold({ adc, quantity: item.quantity })
          );
          nextItem.is_threshold_custom = false;
        }

        return nextItem;
      });
      return {
        ...currentValues,
        items: updatedItems,
      };
    });
  };

  const handleAddPoItem = () => {
    setFormValues((currentValues) => {
      const currentItems = currentValues.items || [];
      return {
        ...currentValues,
        items: [...currentItems, createEmptyPoItem()],
      };
    });
  };

  const handleRemovePoItem = (itemId) => {
    setFormValues((currentValues) => {
      const currentItems = currentValues.items || [];
      if (currentItems.length <= 1) {
        return {
          ...currentValues,
          items: [createEmptyPoItem()],
        };
      }
      return {
        ...currentValues,
        items: currentItems.filter((item) => item.id !== itemId),
      };
    });
  };

  const validateForm = () => {
    if (modalMode === "create") {
      if (!formValues.facility_id) {
        return "Inventory location could not be detected. Please reload the page and try again.";
      }

      if (!formValues.po_number?.trim()) {
        return "Purchase Order (PO) number is required.";
      }

      if (!formValues.supplier_name?.trim()) {
        return "Supplier name is required for this Purchase Order.";
      }

      if (!formValues.date_received) {
        return "Date received is required.";
      }

      const items = formValues.items || [];
      if (items.length === 0) {
        return "At least one medicine item is required.";
      }

      const seenLots = new Set();
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const rowNum = i + 1;

        if (!item.medicine_id) {
          return `Line #${rowNum}: Please select a medicine.`;
        }

        const normLot = normalizeLotNumber(item.batch_number);
        if (!normLot) {
          return `Line #${rowNum}: Lot Number is required.`;
        }

        const lotKey = normLot.toLowerCase();
        if (seenLots.has(lotKey)) {
          return `Line #${rowNum}: Duplicate Lot Number "${item.batch_number}" detected in this PO batch. Each medicine box must have a unique Lot Number.`;
        }
        seenLots.add(lotKey);

        if (
          isLotNumberUsedInPo(
            item.batch_number,
            formValues.po_number,
            inventory,
            null,
            formValues.facility_id
          )
        ) {
          return `Line #${rowNum}: Lot Number "${item.batch_number}" is already used under PO "${formValues.po_number}" in existing inventory.`;
        }

        if (item.quantity === "" || Number(item.quantity) <= 0) {
          return `Line #${rowNum}: Quantity must be greater than zero.`;
        }

        if (item.threshold !== "" && Number(item.threshold) < 0) {
          return `Line #${rowNum}: Minimum threshold cannot be negative.`;
        }

        if (item.unit_cost !== "" && Number(item.unit_cost) < 0) {
          return `Line #${rowNum}: Unit cost cannot be negative.`;
        }

        if (!item.expiration_date) {
          return `Line #${rowNum}: Expiration date is required.`;
        }

        if (!isStrictlyFutureDate(item.expiration_date)) {
          return `Line #${rowNum}: Expiration date must be a future date (cannot be today or in the past).`;
        }

        if (new Date(item.expiration_date) <= new Date(formValues.date_received)) {
          return `Line #${rowNum}: Expiration date must be later than date received.`;
        }
      }

      return "";
    }

    if (!formValues.facility_id) {
      return "Inventory location could not be detected. Please reload the page and try again.";
    }

    if (!formValues.medicine_id) {
      return "Medicine is required.";
    }

    if (!normalizeLotNumber(formValues.batch_number)) {
      return "Lot Number is required.";
    }

    const isEditing = Boolean(selectedItem?.id);
    const isLotChanged =
      isEditing &&
      normalizeLotNumber(formValues.batch_number) !== normalizeLotNumber(selectedItem?.batch_number);

    if (
      (!isEditing || isLotChanged) &&
      formValues.batch_number &&
      isLotNumberUsedInPo(
        formValues.batch_number,
        formValues.po_number,
        inventory,
        selectedItem?.id,
        formValues.facility_id
      )
    ) {
      return `Lot Number "${formValues.batch_number}" is already used under PO "${formValues.po_number || "None"}" in another inventory record.`;
    }

    if (Number(formValues.quantity) < 0 || formValues.quantity === "") {
      return "Quantity must be zero or higher.";
    }

    if (Number(formValues.threshold) < 0 || formValues.threshold === "") {
      return "Threshold must be zero or higher.";
    }

    if (formValues.unit_cost !== "" && Number(formValues.unit_cost) < 0) {
      return "Unit cost cannot be negative.";
    }

    if (!formValues.date_received || !formValues.expiration_date) {
      return "Date received and expiration date are required.";
    }

    if (!isStrictlyFutureDate(formValues.expiration_date)) {
      return "Expiration date must be a future date (cannot be today or in the past).";
    }

    if (new Date(formValues.expiration_date) <= new Date(formValues.date_received)) {
      return "Expiration date must be later than date received.";
    }

    return "";
  };

  const handleSaveInventory = async (event) => {
    event?.preventDefault();

    const validationError = validateForm();
    if (validationError) {
      setInventoryError(validationError);
      return;
    }

    const isEditing = Boolean(selectedItem?.id);

    if (isEditing && !formHasChanges()) {
      setInventoryError("");
      closeModal();
      return;
    }

    setIsSaving(true);
    setInventoryError("");

    if (!isEditing) {
      // Create mode: Multi-item PO batch
      const generatedPoNumber = normalizePoNumber(formValues.po_number);
      const supplierName = (formValues.supplier_name || "").trim() || null;
      const supplierAddress = (formValues.supplier_address || "").trim() || null;
      const supplierContact = (formValues.supplier_contact || "").trim() || null;

      const existingThresholdSnapshot = getSnapshot(STORAGE_KEYS.THRESHOLDS, []);
      const existingThresholdByKey = new Map(
        (Array.isArray(existingThresholdSnapshot) ? existingThresholdSnapshot : [])
          .filter((t) => t?.facility_id && t?.medicine_id)
          .map((t) => [`${t.facility_id}:${t.medicine_id}`, t])
      );

      // Aggregate newly added quantity per medicine in this PO batch
      const addedQtyByMedicine = new Map();
      for (const item of formValues.items || []) {
        if (!item?.medicine_id) continue;
        addedQtyByMedicine.set(
          item.medicine_id,
          (addedQtyByMedicine.get(item.medicine_id) || 0) + (Number(item.quantity) || 0)
        );
      }

      // Compute combined active stock (existing non-return active unexpired stock + newly added qty)
      // and auto-adjust threshold only when the medicine is NOT using a custom threshold.
      const nowTimestamp = new Date().toISOString();
      const uniqueThresholdsToUpsert = [];
      for (const [medicineId, addedQty] of addedQtyByMedicine.entries()) {
        const key = `${formValues.facility_id}:${medicineId}`;
        const existingThr = existingThresholdByKey.get(key);
        if (existingThr?.is_custom) {
          continue;
        }

        const existingActiveQty = (inventory || []).reduce((sum, inv) => {
          if (
            String(inv?.facility_id) === String(formValues.facility_id) &&
            String(inv?.medicine_id) === String(medicineId) &&
            String(inv?.status || "ACTIVE").toUpperCase() === "ACTIVE" &&
            String(inv?.intake_type || "PROCUREMENT").toUpperCase() !== "RETURN" &&
            !inv?.origin_facility_id &&
            !isLotExpired(inv)
          ) {
            return sum + (Number(inv?.quantity) || 0);
          }
          return sum;
        }, 0);

        const combinedTotalQty = existingActiveQty + addedQty;
        uniqueThresholdsToUpsert.push({
          facility_id: formValues.facility_id,
          medicine_id: medicineId,
          threshold: calculateDynamicThreshold({
            adc: consumptionByMedicine[medicineId],
            quantity: combinedTotalQty,
          }),
          is_custom: false,
          updated_at: nowTimestamp,
        });
      }
      const syncThresholdsSnapshotLocally = (thresholdEntries) => {
        if (!Array.isArray(thresholdEntries) || thresholdEntries.length === 0) return;
        const existingThresholds = getSnapshot(STORAGE_KEYS.THRESHOLDS, []);
        const mergedByKey = new Map(
          (Array.isArray(existingThresholds) ? existingThresholds : [])
            .filter((t) => t?.facility_id && t?.medicine_id)
            .map((t) => [`${t.facility_id}:${t.medicine_id}`, t])
        );
        for (const thr of thresholdEntries) {
          const key = `${thr.facility_id}:${thr.medicine_id}`;
          mergedByKey.set(key, { ...(mergedByKey.get(key) || {}), ...thr });
        }
        saveSnapshot(STORAGE_KEYS.THRESHOLDS, Array.from(mergedByKey.values()));
      };

      const recordsToInsert = (formValues.items || []).map((item) => {
        const id = item.id || crypto.randomUUID();
        const med = medicines.find((m) => m.id === item.medicine_id);
        const brandName = (item.brand_name || med?.brand_name || "").trim();
        return {
          id,
          facility_id: formValues.facility_id,
          intake_type: "PROCUREMENT",
          return_reason: null,
          status: "ACTIVE",
          po_number: generatedPoNumber,
          date_received: formValues.date_received,
          medicine_id: item.medicine_id,
          brand_name: brandName || null,
          supplier_name: supplierName,
          supplier_address: supplierAddress,
          supplier_contact: supplierContact,
          batch_number: normalizeLotNumber(item.batch_number),
          quantity: Number(item.quantity),
          unit_cost: item.unit_cost !== "" && item.unit_cost !== null ? Number(item.unit_cost) : 0,
          expiration_date: item.expiration_date,
          updated_at: new Date().toISOString(),
        };
      });

      const persistInventoryBatchesInSqlite = async (records) => {
        if (!isTauriEnvironment() || !records?.length) return;
        const db = await getSqliteDb();
        for (const rec of records) {
          const recordWithId = { ...rec, id: rec.id || crypto.randomUUID() };
          await db.execute(
            `INSERT OR REPLACE INTO inventory (id, facility_id, medicine_id, quantity, batch_number, po_number, unit_cost, date_received, expiration_date, origin_facility_id, intake_type, return_reason, status, brand_name, supplier_name, supplier_address, supplier_contact, data_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              recordWithId.id,
              recordWithId.facility_id,
              recordWithId.medicine_id,
              recordWithId.quantity,
              recordWithId.batch_number,
              recordWithId.po_number || null,
              recordWithId.unit_cost ?? 0,
              recordWithId.date_received,
              recordWithId.expiration_date,
              recordWithId.origin_facility_id || null,
              recordWithId.intake_type || "PROCUREMENT",
              recordWithId.return_reason || null,
              recordWithId.status || "ACTIVE",
              recordWithId.brand_name || null,
              recordWithId.supplier_name || null,
              recordWithId.supplier_address || null,
              recordWithId.supplier_contact || null,
              JSON.stringify(recordWithId),
              recordWithId.updated_at,
            ]
          );
        }
      };

      const persistThresholdsInSqlite = async (thresholds) => {
        if (!isTauriEnvironment() || !thresholds?.length) return;
        const db = await getSqliteDb();
        for (const thr of thresholds) {
          await db.execute(
            `INSERT INTO facility_medicine_thresholds (id, facility_id, medicine_id, threshold, is_custom, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(facility_id, medicine_id) DO UPDATE SET threshold = excluded.threshold, is_custom = excluded.is_custom, updated_at = excluded.updated_at`,
            [crypto.randomUUID(), thr.facility_id, thr.medicine_id, thr.threshold, thr.is_custom ? 1 : 0, thr.updated_at]
          );
        }
      };

      const enqueueCustomThresholds = async (thresholds) => {
        for (const thr of thresholds || []) {
          if (thr.is_custom) {
            await enqueueMutation({
              mutationType: "RPC",
              target: "update_bhw_inventory_threshold",
              payload: {
                p_medicine_id: thr.medicine_id,
                p_threshold: thr.threshold,
                p_facility_id: thr.facility_id,
              },
            });
          }
        }
      };

      const saveOfflineAddStock = async () => {
        const offlinePayloads = recordsToInsert.map((rec) => createOfflineInsertPayload(rec));
        try {
          await persistInventoryBatchesInSqlite(offlinePayloads);
          await persistThresholdsInSqlite(uniqueThresholdsToUpsert);
        } catch (dbErr) {
          console.warn("Failed to write to local SQLite on offline save inventory:", dbErr);
        }

        // Preserve all inventory columns (po_number, unit_cost, brand_name, supplier_*, intake_type, status)
        // in the offline outbox payload so cloud sync records complete PO batch metadata.
        const offlineRecords = [];
        for (const insertPayload of offlinePayloads) {
          const newRecord = {
            ...insertPayload,
            facility: facilities.find((f) => f.id === insertPayload.facility_id),
            origin_facility: facilities.find((f) => f.id === insertPayload.origin_facility_id),
            medicine: medicines.find((m) => m.id === insertPayload.medicine_id),
            supplier: suppliers.find((s) => s.id === insertPayload.supplier_id) || null,
          };
          await enqueueMutation({
            mutationType: "INSERT",
            target: "inventory",
            payload: insertPayload,
          });
          offlineRecords.push(newRecord);
        }
        await enqueueCustomThresholds(uniqueThresholdsToUpsert);
        syncThresholdsSnapshotLocally(uniqueThresholdsToUpsert);

        setInventory((prev) => {
          const next = [...offlineRecords, ...prev];
          saveSnapshot(STORAGE_KEYS.INVENTORY, next);
          return next;
        });

        setIsSaving(false);
        closeModal();
      };

      const isOnline = isCurrentNetworkOnline();

      if (!isOnline) {
        await saveOfflineAddStock();
        return;
      }

      try {
        // Insert new inventory batches FIRST so DB stock-alert triggers evaluate the new combined
        // total stock before auto-adjusted thresholds are upserted (prevents ghost Low/Critical alerts).
        let insertRes = await supabase.from("inventory").insert(recordsToInsert);

        if (insertRes.error) {
          if (
            insertRes.error.code === "42703" ||
            String(insertRes.error.message || "").toLowerCase().includes("does not exist") ||
            String(insertRes.error.message || "").toLowerCase().includes("column")
          ) {
            const fallbackRecords = recordsToInsert.map((rec) => ({
              id: rec.id,
              ...Object.fromEntries(
                Object.entries(rec).filter(
                  ([key]) =>
                    ![
                      "origin_facility_id",
                      "intake_type",
                      "return_reason",
                      "status",
                      "po_number",
                      "unit_cost",
                      "brand_name",
                      "supplier_name",
                      "supplier_address",
                      "supplier_contact",
                    ].includes(key)
                )
              ),
            }));
            insertRes = await supabase.from("inventory").insert(fallbackRecords);
          }
        }

        if (insertRes.error) {
          throw insertRes.error;
        }

        // Optimistically prepend newly inserted batches into STORAGE_KEYS.INVENTORY
        // BEFORE updating STORAGE_KEYS.THRESHOLDS so local snapshots never pair a new
        // auto-adjusted threshold with stale pre-intake stock quantities.
        const hydratedNewRecords = recordsToInsert.map((rec) => ({
          ...rec,
          facility: facilities.find((f) => f.id === rec.facility_id) || null,
          origin_facility: facilities.find((f) => f.id === rec.origin_facility_id) || null,
          medicine: medicines.find((m) => m.id === rec.medicine_id) || null,
          supplier: suppliers.find((s) => s.id === rec.supplier_id) || null,
        }));
        setInventory((prev) => {
          const existingIds = new Set(hydratedNewRecords.map((r) => String(r.id)));
          const next = [
            ...hydratedNewRecords,
            ...(Array.isArray(prev) ? prev.filter((r) => !existingIds.has(String(r?.id))) : []),
          ];
          saveSnapshot(STORAGE_KEYS.INVENTORY, next);
          return next;
        });

        if (uniqueThresholdsToUpsert.length > 0) {
          try {
            const { error: thrErr } = await supabase
              .from("facility_medicine_thresholds")
              .upsert(uniqueThresholdsToUpsert, { onConflict: "facility_id,medicine_id" });
            if (thrErr) {
              console.warn("Could not upsert facility_medicine_thresholds:", thrErr);
              if (!isCurrentNetworkOnline() || isConnectivityError(thrErr)) {
                await enqueueCustomThresholds(uniqueThresholdsToUpsert);
              }
            }
          } catch (thrErr) {
            console.warn("Could not upsert facility_medicine_thresholds:", thrErr);
            if (!isCurrentNetworkOnline() || isConnectivityError(thrErr)) {
              await enqueueCustomThresholds(uniqueThresholdsToUpsert);
            }
          }
          syncThresholdsSnapshotLocally(uniqueThresholdsToUpsert);
        }

        try {
          await persistInventoryBatchesInSqlite(recordsToInsert);
          await persistThresholdsInSqlite(uniqueThresholdsToUpsert);
        } catch (dbErr) {
          console.warn("Failed to write to local SQLite on save inventory:", dbErr);
        }

        setIsSaving(false);
        closeModal();
        await loadInventory();
      } catch (error) {
        const isNetworkErr =
          !isCurrentNetworkOnline() ||
          isConnectivityError(error);

        if (isNetworkErr) {
          await saveOfflineAddStock();
        } else {
          setInventoryError(error.message || "Failed to record inventory batch.");
          setIsSaving(false);
        }
      }
      return;
    }

    // Edit mode: single lot update
    const payload = {
      facility_id: formValues.facility_id,
      medicine_id: formValues.medicine_id,
      brand_name: formValues.brand_name?.trim() || null,
      supplier_name: formValues.supplier_name?.trim() || null,
      supplier_address: formValues.supplier_address?.trim() || null,
      supplier_contact: formValues.supplier_contact?.trim() || null,
      quantity: Number(formValues.quantity),
      threshold: Number(formValues.threshold ?? selectedItem?.threshold ?? 0),
      batch_number: normalizeLotNumber(formValues.batch_number),
      po_number: normalizePoNumber(formValues.po_number) || null,
      unit_cost: formValues.unit_cost !== "" && formValues.unit_cost !== null ? Number(formValues.unit_cost) : null,
      date_received: formValues.date_received,
      expiration_date: formValues.expiration_date,
      updated_at: new Date().toISOString(),
    };

    const originalQuantity = Number(selectedItem?.quantity ?? 0);
    const preservedOriginFacilityId = selectedItem?.origin_facility_id || null;
    const preservedIntakeType = selectedItem?.intake_type || "PROCUREMENT";
    const preservedReturnReason = selectedItem?.return_reason || null;
    // Do not send p_threshold on batch edits unless explicitly changing the threshold,
    // because update_inventory_batch_delta forces facility_medicine_thresholds.is_custom = true
    // whenever p_threshold is non-null.
    const explicitThreshold =
      formValues.threshold !== undefined &&
      formValues.threshold !== "" &&
      Number(formValues.threshold) !== Number(selectedItem?.threshold ?? 0)
        ? Number(formValues.threshold)
        : null;
    const rpcDeltaPayload = {
      p_batch_number: payload.batch_number,
      p_date_received: payload.date_received,
      p_expiration_date: payload.expiration_date,
      p_inventory_id: selectedItem.id,
      p_po_number: payload.po_number ?? "",
      p_quantity: payload.quantity,
      p_original_quantity: originalQuantity,
      p_supplier_id: null,
      p_threshold: explicitThreshold,
      p_unit_cost:
        payload.unit_cost !== "" && payload.unit_cost !== null && !isNaN(payload.unit_cost)
          ? Number(payload.unit_cost)
          : -1,
      p_brand_name: payload.brand_name ?? "",
      p_supplier_name: payload.supplier_name ?? "",
      p_supplier_address: payload.supplier_address ?? "",
      p_supplier_contact: payload.supplier_contact ?? "",
    };

    const persistEditedBatchToSqlite = async () => {
      if (!isTauriEnvironment()) return;
      try {
        const db = await getSqliteDb();
        const updatedRecordForJson = {
          ...(selectedItem || {}),
          ...payload,
          id: selectedItem.id,
          origin_facility_id: preservedOriginFacilityId,
          intake_type: preservedIntakeType,
          return_reason: preservedReturnReason,
        };
        await db.execute(
          `UPDATE inventory SET batch_number = ?, date_received = ?, expiration_date = ?, quantity = ?, po_number = ?, unit_cost = ?, origin_facility_id = ?, intake_type = ?, return_reason = ?, brand_name = ?, supplier_name = ?, supplier_address = ?, supplier_contact = ?, data_json = ?, updated_at = ? WHERE id = ?`,
          [
            payload.batch_number,
            payload.date_received,
            payload.expiration_date,
            payload.quantity,
            payload.po_number,
            payload.unit_cost,
            preservedOriginFacilityId,
            preservedIntakeType,
            preservedReturnReason,
            payload.brand_name,
            payload.supplier_name,
            payload.supplier_address,
            payload.supplier_contact,
            JSON.stringify(updatedRecordForJson),
            payload.updated_at,
            selectedItem.id,
          ]
        );
        if (explicitThreshold !== null) {
          await db.execute(
            `INSERT INTO facility_medicine_thresholds (id, facility_id, medicine_id, threshold, is_custom, updated_at)
             VALUES (?, ?, ?, ?, 1, ?)
             ON CONFLICT(facility_id, medicine_id) DO UPDATE SET threshold = excluded.threshold, is_custom = 1, updated_at = excluded.updated_at`,
            [crypto.randomUUID(), payload.facility_id, payload.medicine_id, explicitThreshold, payload.updated_at]
          );
        }
      } catch (dbErr) {
        console.warn("Failed to update local SQLite on batch edit:", dbErr);
      }
    };

    const applyLocalEditSnapshot = () => {
      setInventory((prev) => {
        const next = prev.map((item) =>
          item.id === selectedItem.id
            ? {
                ...item,
                ...payload,
                origin_facility_id: preservedOriginFacilityId,
                intake_type: preservedIntakeType,
                return_reason: preservedReturnReason,
              }
            : item
        );
        saveSnapshot(STORAGE_KEYS.INVENTORY, next);
        return next;
      });
    };

    const isOnline = isCurrentNetworkOnline();

    if (!isOnline) {
      await enqueueMutation({
        mutationType: "RPC",
        target: "update_inventory_batch_delta",
        payload: rpcDeltaPayload,
      });
      await persistEditedBatchToSqlite();
      applyLocalEditSnapshot();
      setIsSaving(false);
      closeModal();
      return;
    }

    try {
      const rpcResult = await supabase.rpc("update_inventory_batch_delta", rpcDeltaPayload);

      if (rpcResult.error) {
        throw rpcResult.error;
      }

      await persistEditedBatchToSqlite();

      setIsSaving(false);
      closeModal();
      await loadInventory();
    } catch (error) {
      const isNetworkErr =
        !isCurrentNetworkOnline() ||
        isConnectivityError(error);

      if (isNetworkErr) {
        await enqueueMutation({
          mutationType: "RPC",
          target: "update_inventory_batch_delta",
          payload: rpcDeltaPayload,
        });
        await persistEditedBatchToSqlite();
        applyLocalEditSnapshot();
        setIsSaving(false);
        closeModal();
      } else {
        setInventoryError(error.message || "Failed to update inventory batch.");
        setIsSaving(false);
      }
    }
  };

  const handleDisposeStock = async (target, { method, remarks } = {}) => {
    const lots = Array.isArray(target) ? target : [target];
    const validLots = lots.filter((l) => l?.id);
    if (validLots.length === 0) return false;

    setIsSaving(true);
    setInventoryError("");

    const disposalMethod = method?.trim() || "Condemned & Disposed";
    const nowIso = new Date().toISOString();
    const lotIds = validLots.map((l) => l.id);
    const lotIdSet = new Set(lotIds);
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const uuidLotIds = lotIds.filter((id) => uuidRegex.test(String(id)));
    const disposeRpcPayload = {
      p_inventory_ids: uuidLotIds,
      p_method: disposalMethod,
      p_remarks: remarks?.trim() || null,
    };

    const updatedLotsMap = new Map();
    validLots.forEach((l) => {
      updatedLotsMap.set(l.id, {
        ...l,
        status: "DISPOSED",
        disposed_quantity: Number(l.disposed_quantity || 0) + Number(l.quantity || 0),
        quantity: 0,
        disposed_at: nowIso,
        disposal_method: disposalMethod,
        disposed_by: profile?.id,
        updated_at: nowIso,
      });
    });

    const persistDisposedLotsToSqlite = async (label = "stock disposal") => {
      if (!isTauriEnvironment()) return;
      try {
        const db = await getSqliteDb();
        for (const l of validLots) {
          const updatedLot = updatedLotsMap.get(l.id);
          await db.execute(
            `UPDATE inventory SET status = 'DISPOSED', disposed_quantity = ?, quantity = 0, disposed_at = ?, disposal_method = ?, disposed_by = ?, data_json = ?, updated_at = ? WHERE id = ?`,
            [
              updatedLot.disposed_quantity,
              nowIso,
              disposalMethod,
              profile?.id || null,
              JSON.stringify(updatedLot),
              nowIso,
              l.id,
            ]
          );
        }
      } catch (dbErr) {
        console.warn(`Failed to update local SQLite on ${label}:`, dbErr);
      }
    };

    const applyDisposedLotsToSnapshot = () => {
      setInventory((prev) => {
        const next = prev.map((item) => (lotIdSet.has(item.id) ? updatedLotsMap.get(item.id) : item));
        saveSnapshot(STORAGE_KEYS.INVENTORY, next);
        return next;
      });
    };

    const isOnline = isCurrentNetworkOnline();

    if (!isOnline) {
      if (uuidLotIds.length > 0) {
        await enqueueMutation({
          mutationType: "RPC",
          target: "dispose_inventory_batches",
          payload: disposeRpcPayload,
        });
      }
      await persistDisposedLotsToSqlite("stock disposal");
      applyDisposedLotsToSnapshot();
      setIsSaving(false);
      closeModal();
      return true;
    }

    try {
      if (uuidLotIds.length > 0) {
        const { error } = await supabase.rpc("dispose_inventory_batches", disposeRpcPayload);
        if (error) {
          throw error;
        }
      }

      await persistDisposedLotsToSqlite("stock disposal");
      applyDisposedLotsToSnapshot();

      setIsSaving(false);
      closeModal();
      await loadInventory();
      return true;
    } catch (err) {
      const isNetworkErr =
        !isCurrentNetworkOnline() ||
        isConnectivityError(err);

      if (isNetworkErr) {
        if (uuidLotIds.length > 0) {
          await enqueueMutation({
            mutationType: "RPC",
            target: "dispose_inventory_batches",
            payload: disposeRpcPayload,
          });
        }
        await persistDisposedLotsToSqlite("stock disposal fallback");
        applyDisposedLotsToSnapshot();
        setIsSaving(false);
        closeModal();
        return true;
      }

      console.error("Disposal error:", err);
      setInventoryError(err?.message || "Failed to dispose stock.");
      setIsSaving(false);
      throw err;
    }
  };

  const handleUpdateThreshold = async ({ medicineId, threshold, facilityId }) => {
    const targetFacilityId = facilityId || profile?.facility_id;
    if (!targetFacilityId) {
      const err = new Error("Facility ID could not be detected. Please reload and try again.");
      setInventoryError(err.message);
      throw err;
    }

    if (isBhw && targetFacilityId !== profile?.facility_id) {
      const err = new Error("You can only edit inventory thresholds for your own barangay health station.");
      setInventoryError(err.message);
      throw err;
    }

    const numericThreshold = Number(threshold);
    if (!Number.isFinite(numericThreshold) || numericThreshold < 0) {
      const err = new Error("Threshold must be zero or higher.");
      setInventoryError(err.message);
      throw err;
    }

    const updateKey = `${targetFacilityId}:${medicineId}`;

    // Concurrency guard: If an update for this medicine at this facility is currently in flight, await existing request
    if (inFlightThresholdUpdates.current.has(updateKey)) {
      return inFlightThresholdUpdates.current.get(updateKey);
    }

    // Short-circuit if this facility item already has the requested threshold set
    const existingItem = inventory.find(
      (item) => item.facility_id === targetFacilityId && item.medicine_id === medicineId
    );
    if (existingItem && Number(existingItem.threshold) === numericThreshold && existingItem.is_threshold_custom) {
      return { success: true, threshold: numericThreshold };
    }

    const executeUpdate = (async () => {
      setIsSaving(true);
      setInventoryError("");

      try {
        const isOnline = isCurrentNetworkOnline();

        if (!isOnline) {
          await enqueueMutation({
            mutationType: "RPC",
            target: "update_bhw_inventory_threshold",
            payload: {
              p_medicine_id: medicineId,
              p_threshold: numericThreshold,
              p_facility_id: targetFacilityId,
            },
          });

          if (isTauriEnvironment()) {
            try {
              const db = await getSqliteDb();
              const nowIso = new Date().toISOString();
              await db.execute(
                "INSERT INTO facility_medicine_thresholds (id, facility_id, medicine_id, threshold, is_custom, updated_at) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(facility_id, medicine_id) DO UPDATE SET threshold = excluded.threshold, is_custom = 1, updated_at = excluded.updated_at",
                [crypto.randomUUID(), targetFacilityId, medicineId, numericThreshold, nowIso]
              );
            } catch (dbErr) {
              console.warn("Failed to update local SQLite on threshold update:", dbErr);
            }
          }
        } else {
          const { error } = await supabase.rpc("update_bhw_inventory_threshold", {
            p_medicine_id: medicineId,
            p_threshold: numericThreshold,
            p_facility_id: targetFacilityId,
          });

          if (error) {
            throw error;
          }

          if (isTauriEnvironment()) {
            try {
              const db = await getSqliteDb();
              const nowIso = new Date().toISOString();
              await db.execute(
                "INSERT INTO facility_medicine_thresholds (id, facility_id, medicine_id, threshold, is_custom, updated_at) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(facility_id, medicine_id) DO UPDATE SET threshold = excluded.threshold, is_custom = 1, updated_at = excluded.updated_at",
                [crypto.randomUUID(), targetFacilityId, medicineId, numericThreshold, nowIso]
              );
            } catch (dbErr) {
              console.warn("Failed to update local SQLite cache on threshold update:", dbErr);
            }
          }
        }

        setInventory((prev) => {
          const updated = prev.map((item) => {
            if (item.facility_id === targetFacilityId && item.medicine_id === medicineId) {
              return {
                ...item,
                threshold: numericThreshold,
                is_threshold_custom: true,
                updated_at: new Date().toISOString(),
              };
            }
            return item;
          });
          saveSnapshot(STORAGE_KEYS.INVENTORY, updated);
          return updated;
        });

        // Also update STORAGE_KEYS.THRESHOLDS so offline consumers (Dashboard, Requests, Reports)
        // immediately see the updated custom threshold.
        const existingThresholds = getSnapshot(STORAGE_KEYS.THRESHOLDS, []);
        const nextThresholds = Array.isArray(existingThresholds) ? [...existingThresholds] : [];
        const matchIdx = nextThresholds.findIndex(
          (t) => t?.facility_id === targetFacilityId && t?.medicine_id === medicineId
        );
        const updatedThresholdEntry = {
          id: matchIdx >= 0 ? nextThresholds[matchIdx].id : crypto.randomUUID(),
          facility_id: targetFacilityId,
          medicine_id: medicineId,
          threshold: numericThreshold,
          is_custom: true,
          updated_at: new Date().toISOString(),
        };
        if (matchIdx >= 0) nextThresholds[matchIdx] = updatedThresholdEntry;
        else nextThresholds.push(updatedThresholdEntry);
        saveSnapshot(STORAGE_KEYS.THRESHOLDS, nextThresholds);

        return { success: true, threshold: numericThreshold };
      } catch (err) {
        const msg = err.message || "Failed to update inventory threshold.";
        setInventoryError(msg);
        throw err;
      } finally {
        setIsSaving(false);
        inFlightThresholdUpdates.current.delete(updateKey);
      }
    })();

    inFlightThresholdUpdates.current.set(updateKey, executeUpdate);
    return executeUpdate;
  };

  return {
    profile,
    canManage,
    ownFacilityId,
    ownFacilityName,
    today,
    inventory,
    facilities,
    medicines,
    suppliers,
    consumptionByMedicine,
    facilityOptions,
    selectedFacility,
    viewingOwnFacility,
    scopeInventory,
    inventoryTab,
    selectInventoryTab,
    dispensableItemCount,
    expiredItemCount,
    returnedItemCount,
    returnedLots,
    summary,
    expiredSummary,
    returnedSummary,
    returnsSummary,
    reorderQtyByItemId,
    searchTerm,
    setSearchTerm,
    facilityFilter,
    stockFilter,
    setStockFilter,
    inventorySort,
    currentPage,
    setCurrentPage,
    isLoading,
    isSaving,
    inventoryError,
    modalMode,
    selectedItem,
    formValues,
    filteredInventory,
    sortedInventory,
    paginatedInventory,
    totalPages,
    hasActiveFilters,
    openCreateModal,
    handleSort,
    handleMedicineOrder,
    selectFacility,
    clearFilters,
    toggleStockFilter,
    handleExportExcel,
    openItemModal,
    closeModal,
    handleFieldChange,
    handlePoItemChange,
    handleAddPoItem,
    handleRemovePoItem,
    handleSaveInventory,
    handleDisposeStock,
    handleUpdateThreshold,
    refreshInventory: () => loadInventory(false),
    reservedByMedicine,
    reservationsByMedicine,
  };
}
