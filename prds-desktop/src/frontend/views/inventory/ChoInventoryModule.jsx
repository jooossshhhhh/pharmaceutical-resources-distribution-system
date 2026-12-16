import { useState, useMemo, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Boxes,
  AlertOctagon,
  AlertTriangle,
  Clock,
  PackageX,
  Banknote,
  ClipboardCheck,
  RefreshCw,
} from "lucide-react";
import AdminShell from "../../components/layout/AdminShell";
import { useAuth } from "../../context/useAuth";
import { logoutUser } from "@backend/services/auth/authService";
import {
  DisposeStockModal,
  FacilityPicker,
  InventoryTabToggle,
  InventoryTable,
  MedicineOrderToggle,
  MetricCard,
  PlusIcon,
  SearchIcon,
} from "./inventoryComponents";
import {
  formatCurrency,
  formatNumber,
  isCommercialInventoryRow,
  isDisposedLot,
  isLotExpired,
} from "@shared/utils/inventoryUtils";
import { useInventoryData } from "@backend/services/inventoryData";
import { ChoStockModal } from "./components/ChoStockModal";
import { MedicineStockDetailsView } from "./components/MedicineStockDetailsView";
import {
  isChoFacility,
  isPaperBasedFacility,
  recordMonthlyReconciliation,
} from "@shared/utils/facilityUtils";
import BarangayStockReconciliationModal from "./components/BarangayStockReconciliationModal";
import { getSnapshot, saveSnapshot, STORAGE_KEYS } from "@backend/database/snapshotStore";
import { enqueueMutation } from "@backend/sync/outboxQueue";
import { supabase } from "@backend/client/supabase";
import { isCurrentNetworkOnline } from "@backend/sync/networkStatus";
import { isConnectivityError } from "@backend/client/networkErrorUtils";
import { getSqliteDb, isTauriEnvironment } from "@backend/database/sqliteClient";

export default function ChoInventoryModule() {
  const { profile } = useAuth();
  const data = useInventoryData({ isBhw: false });
  const [disposingLot, setDisposingLot] = useState(null);
  const [isDisposing, setIsDisposing] = useState(false);
  const [viewingMedicine, setViewingMedicine] = useState(null);

  const {
    inventory,
    canManage,
    ownFacilityId,
    today,
    facilities,
    facilityOptions,
    facilityFilter,
    selectFacility,
    selectedFacility,
    viewingOwnFacility,
    medicines,
    suppliers,
    consumptionByMedicine,
    inventoryTab,
    selectInventoryTab,
    summary,
    expiredSummary,
    searchTerm,
    setSearchTerm,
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
    paginatedInventory,
    totalPages,
    hasActiveFilters,
    openCreateModal,
    handleSort,
    handleMedicineOrder,
    clearFilters,
    toggleStockFilter,
    openItemModal,
    closeModal,
    handleFieldChange,
    handlePoItemChange,
    handleAddPoItem,
    handleRemovePoItem,
    handleSaveInventory,
    handleDisposeStock,
    handleUpdateThreshold,
    refreshInventory,
  } = data;

  const navigate = useNavigate();
  const location = useLocation();
  const [isReconcilingStock, setIsReconcilingStock] = useState(false);
  const [isSavingReconciliation, setIsSavingReconciliation] = useState(false);
  const [reconciliationNotice, setReconciliationNotice] = useState("");

  useEffect(() => {
    const state = location.state;
    if (!state) return undefined;

    const timer = setTimeout(() => {
      if (state.inventoryTab) {
        setViewingMedicine(null);
        selectInventoryTab(state.inventoryTab);
      }
      if (state.filterMedicineName) {
        setSearchTerm(state.filterMedicineName);
      }
      if (state.stockFilter) {
        setStockFilter(state.stockFilter);
      }
      if (state.facilityFilter) {
        selectFacility(state.facilityFilter);
      } else if (state.facilityId) {
        selectFacility(state.facilityId);
      }
      if (state.openReconciliation) {
        setIsReconcilingStock(true);
      }
      if (state.openAddStock && canManage) {
        if (ownFacilityId) {
          selectFacility(ownFacilityId);
        }
        openCreateModal("PROCUREMENT", state.prefillMedicineId || "");
      }

      // Clear React Router location state immediately so future clicks on category cards are not overridden
      navigate(location.pathname, { replace: true, state: null });
    }, 0);
    return () => clearTimeout(timer);
  }, [location.state, location.pathname, navigate, selectInventoryTab, setSearchTerm, setStockFilter, selectFacility, canManage, ownFacilityId, openCreateModal]);

  const headerTitle =
    inventoryTab === "EXPIRED"
      ? "Expired Stock Quarantine"
      : selectedFacility
        ? `${selectedFacility.facility_name} Inventory`
        : "City Health Office - City of Naga Inventory";

  const headerDescription =
    inventoryTab === "EXPIRED"
      ? "Expired medicines locked from dispensing until properly disposed."
      : selectedFacility
        ? `Track medicine stock levels and lot batches for ${selectedFacility.facility_name}.`
        : "Track medicine stock levels and lot batches for City Health Office - City of Naga.";

  const totalItemsSub =
    inventoryTab === "EXPIRED"
      ? expiredSummary.totalLots > 0
        ? `${formatNumber(expiredSummary.totalLots)} ${expiredSummary.totalLots === 1 ? "batch" : "batches"} · ${expiredSummary.affectedFacilities} ${expiredSummary.affectedFacilities === 1 ? "facility" : "facilities"}`
        : "no expired stock"
      : selectedFacility
        ? `in ${selectedFacility.facility_name}`
        : "in City Health Office - City of Naga";

  const criticalSub = summary.stockedOut > 0 ? `${formatNumber(summary.stockedOut)} out of stock` : "needs immediate restock";

  const activeViewingItem = useMemo(() => {
    if (!viewingMedicine) return null;
    return (
      filteredInventory.find(
        (item) => item.medicine_id === viewingMedicine.medicine_id || item.id === viewingMedicine.id
      ) || viewingMedicine
    );
  }, [filteredInventory, viewingMedicine]);

  const isBarangayView = useMemo(() => {
    const viewingFacility = activeViewingItem?.facility || selectedFacility;
    return Boolean(viewingFacility && !isChoFacility(viewingFacility));
  }, [activeViewingItem, selectedFacility]);

  const handleSelectTab = (tab) => {
    setViewingMedicine(null);
    selectInventoryTab(tab);
  };

  const handleOpenItem = (item) => {
    if (inventoryTab === "EXPIRED") {
      setDisposingLot(item);
    } else {
      setViewingMedicine(item);
    }
  };

  const requestRows = useMemo(() => {
    return getSnapshot(STORAGE_KEYS.REQUESTS, []);
  }, []);

  const handleSaveReconciliation = async ({
    facilityId,
    facilityName,
    year,
    month,
    monthName,
    updates,
  }) => {
    setIsSavingReconciliation(true);
    try {
      const currentInventory = getSnapshot(STORAGE_KEYS.INVENTORY, inventory);
      let nextInventory = [...currentInventory];
      const isActiveReconcilableLot = (row) =>
        row &&
        !isDisposedLot(row) &&
        !isLotExpired(row) &&
        isCommercialInventoryRow(row);
      const batchMutations = [];

      for (const u of updates) {
        const { medicineId, endingStock, previousStock } = u;
        const targetDiff = endingStock - previousStock;

        if (targetDiff < 0) {
          // Stock consumed: deduct from active non-expired commercial batches via FEFO (oldest expiry first)
          let toDeduct = Math.abs(targetDiff);
          const batches = nextInventory
            .filter(
              (row) =>
                String(row.facility_id) === String(facilityId) &&
                String(row.medicine_id) === String(medicineId) &&
                isActiveReconcilableLot(row)
            )
            .sort(
              (a, b) =>
                new Date(a.expiration_date || "9999-12-31") -
                new Date(b.expiration_date || "9999-12-31")
            );

          for (const batch of batches) {
            if (toDeduct <= 0) break;
            const currentQty = Number(batch.quantity || 0);
            const deductFromThis = Math.min(currentQty, toDeduct);
            const newQty = Math.max(0, currentQty - deductFromThis);
            toDeduct -= deductFromThis;
            const updatedAt = new Date().toISOString();
            const updatedBatch = { ...batch, quantity: newQty, updated_at: updatedAt };

            nextInventory = nextInventory.map((row) =>
              row.id === batch.id ? updatedBatch : row
            );
            batchMutations.push({ id: batch.id, newQty, updatedAt, updatedBatch });
          }
        } else if (targetDiff > 0) {
          // Stock adjusted upwards on active commercial lot
          const batches = nextInventory.filter(
            (row) =>
              String(row.facility_id) === String(facilityId) &&
              String(row.medicine_id) === String(medicineId) &&
              isActiveReconcilableLot(row)
          );
          if (batches.length > 0) {
            const latestBatch = batches[batches.length - 1];
            const newQty = Number(latestBatch.quantity || 0) + targetDiff;
            const updatedAt = new Date().toISOString();
            const updatedBatch = { ...latestBatch, quantity: newQty, updated_at: updatedAt };
            nextInventory = nextInventory.map((row) =>
              row.id === latestBatch.id ? updatedBatch : row
            );
            batchMutations.push({ id: latestBatch.id, newQty, updatedAt, updatedBatch });
          }
        }
      }

      if (isTauriEnvironment() && batchMutations.length > 0) {
        try {
          const db = await getSqliteDb();
          for (const mut of batchMutations) {
            await db.execute(
              "UPDATE inventory SET quantity = ?, data_json = ?, updated_at = ? WHERE id = ?",
              [mut.newQty, JSON.stringify(mut.updatedBatch), mut.updatedAt, mut.id]
            );
          }
        } catch (sqliteErr) {
          console.warn("[ChoInventoryModule] SQLite reconciliation update warning:", sqliteErr);
        }
      }

      const online = isCurrentNetworkOnline();
      for (const mut of batchMutations) {
        if (online) {
          try {
            const { error } = await supabase
              .from("inventory")
              .update({ quantity: mut.newQty, updated_at: mut.updatedAt })
              .eq("id", mut.id);
            if (error) throw error;
            continue;
          } catch (cloudErr) {
            if (!isConnectivityError(cloudErr)) {
              console.warn("[ChoInventoryModule] Cloud reconciliation update failed, queuing:", cloudErr);
            }
          }
        }
        await enqueueMutation({
          userId: profile?.id,
          facilityId,
          mutationType: "UPDATE",
          target: "inventory",
          payload: { id: mut.id, values: { quantity: mut.newQty } },
        });
      }

      saveSnapshot(STORAGE_KEYS.INVENTORY, nextInventory);
      recordMonthlyReconciliation({
        facilityId,
        facilityName,
        year,
        month,
        itemCount: updates.length,
      });
      // Notify listeners without triggering an immediate full cloud overwrite of unsynced mutations
      window.dispatchEvent(new CustomEvent("prds:inventory-updated-by-module"));
      if (online) {
        window.dispatchEvent(new CustomEvent("prds:inventory-changed"));
      }
      setReconciliationNotice(
        `Monthly stock for ${facilityName} (${monthName} ${year}) was successfully reconciled. Remaining balances and dispensed stock updated.`
      );
    } finally {
      setIsSavingReconciliation(false);
    }
  };

  return (
    <AdminShell currentDateTime={today} profile={profile} onSignOut={logoutUser}>
      {inventoryError && !modalMode && (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700">
          {inventoryError}
        </p>
      )}

      {reconciliationNotice && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
          <span>{reconciliationNotice}</span>
          <button
            type="button"
            onClick={() => setReconciliationNotice("")}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {activeViewingItem ? (
        <MedicineStockDetailsView
          item={activeViewingItem}
          canManage={canManage}
          isBhw={isBarangayView}
          facilityName={activeViewingItem?.facility?.facility_name || selectedFacility?.facility_name || "City Health Office - City of Naga"}
          onBack={() => setViewingMedicine(null)}
          onEditLot={(lot) => openItemModal(lot, "edit")}
          onDisposeLot={(lot) => setDisposingLot(lot)}
          onUpdateThreshold={handleUpdateThreshold}
          consumptionByMedicine={consumptionByMedicine}
        />
      ) : (
        <>
          <section className="rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] px-4 py-3 shadow-xs">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black leading-none text-[#1B2B30]">{headerTitle}</h2>
                </div>
                <p className="mt-1 text-xs font-semibold text-[#5B7077]">
                  {headerDescription}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {inventoryTab !== "EXPIRED" && (
                  <FacilityPicker
                    facilities={facilityOptions}
                    value={facilityFilter}
                    onSelect={selectFacility}
                    className="w-full sm:w-64"
                    showAllOption={false}
                  />
                )}
                <InventoryTabToggle
                  activeTab={inventoryTab}
                  onSelectTab={handleSelectTab}
                />
              </div>
            </div>
          </section>

      {inventoryTab === "EXPIRED" ? (
        <div className="mt-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-4">
          <MetricCard
            label="Expired Medicines"
            value={formatNumber(expiredSummary.totalItems)}
            icon={<AlertOctagon className="h-4 w-4" />}
            tone="red"
            sub={totalItemsSub}
            compact
          />
          <MetricCard
            label="Total Expired Units"
            value={formatNumber(expiredSummary.totalUnits)}
            icon={<PackageX className="h-4 w-4" />}
            tone="orange"
            sub="locked from dispensing"
            compact
          />
          <MetricCard
            label="Estimated Loss Value"
            value={formatCurrency(expiredSummary.totalLossValue)}
            icon={<Banknote className="h-4 w-4" />}
            tone="blue"
            sub="based on unit acquisition cost"
            compact
          />
          <MetricCard
            label="Disposed Batches"
            value={formatNumber(expiredSummary.disposedLotsCount)}
            icon={<ClipboardCheck className="h-4 w-4" />}
            tone="emerald"
            sub={
              expiredSummary.disposedUnits > 0
                ? `${formatNumber(expiredSummary.disposedUnits)} units recorded`
                : "logged after disposal"
            }
            compact
          />
        </div>
      ) : (
        <div className="mt-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-4">
          <MetricCard
            label="All Stock"
            value={formatNumber(summary.totalItems)}
            icon={<Boxes className="h-4 w-4" />}
            tone="blue"
            sub={totalItemsSub}
            onClick={() => {
              setStockFilter("ALL");
              setCurrentPage(1);
            }}
            active={stockFilter === "ALL"}
            compact
          />
          <MetricCard
            label="Critical Stock"
            value={formatNumber(summary.critical)}
            icon={<AlertOctagon className="h-4 w-4" />}
            tone="red"
            sub={criticalSub}
            onClick={() => toggleStockFilter("CRITICAL")}
            active={stockFilter === "CRITICAL"}
            compact
          />
          <MetricCard
            label="Low Stock"
            value={formatNumber(summary.low)}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone="amber"
            sub="restock recommended"
            onClick={() => toggleStockFilter("LOW")}
            active={stockFilter === "LOW"}
            compact
          />
          <MetricCard
            label="Near Expiry"
            value={formatNumber(summary.expiring)}
            icon={<Clock className="h-4 w-4" />}
            tone="orange"
            sub="within the next 30 days"
            onClick={() => toggleStockFilter("EXPIRING")}
            active={stockFilter === "EXPIRING"}
            compact
          />
        </div>
      )}

      <section className="mt-3.5 overflow-hidden rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-xs">
        <div className="flex flex-col gap-2.5 border-b border-[#CFDDE0]/60 px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
          <h2 className="text-base font-black text-[#1B2B30]">
            {inventoryTab === "EXPIRED" ? "Expired Stocks List" : "Dispensable Stock List"}
          </h2>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="relative block sm:w-80">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5B7077]">
                <SearchIcon />
              </span>
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => {
                  setSearchTerm(event.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search medicine, brand, lot number..."
                className="h-9 w-full rounded-lg border border-[#CFDDE0] bg-[#F9FBFB] pl-9 pr-3 text-sm font-medium text-[#1B2B30] outline-none transition placeholder:text-[#5B7077] focus:border-[#34769B] focus:ring-2 focus:ring-[#34769B]/20"
              />
            </label>
            <div className="flex items-center gap-2">
              <MedicineOrderToggle
                direction={inventorySort.key === "medicine" ? inventorySort.direction : "ASC"}
                onToggle={handleMedicineOrder}
              />

              <button
                type="button"
                onClick={refreshInventory}
                disabled={isLoading}
                title="Refresh inventory"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CFDDE0] bg-white px-3 text-xs font-bold text-[#1B2B30] shadow-2xs transition hover:bg-[#E5EFF1] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-[#34769B]" : "text-[#5B7077]"}`} />
                <span>Refresh</span>
              </button>

              {canManage && inventoryTab !== "EXPIRED" && (viewingOwnFacility || isChoFacility(selectedFacility)) && (
                <button
                  type="button"
                  onClick={() => openCreateModal("PROCUREMENT")}
                  className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-bold text-white shadow-sm transition active:scale-[0.99] cursor-pointer"
                >
                  <PlusIcon />
                  Add Stock
                </button>
              )}

              {canManage && inventoryTab !== "EXPIRED" && selectedFacility && isPaperBasedFacility(selectedFacility) && (
                <button
                  type="button"
                  onClick={() => setIsReconcilingStock(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 text-xs font-bold text-amber-900 shadow-xs transition hover:bg-amber-100 active:scale-[0.99] cursor-pointer"
                  title="Reconcile Beginning & Ending Stocks for this health center"
                >
                  <ClipboardCheck className="h-4 w-4 text-amber-700" />
                  <span>Monthly Reconciliation</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <InventoryTable
          variant="medicine"
          rows={paginatedInventory}
          isLoading={isLoading}
          totalCount={filteredInventory.length}
          hasActiveFilters={hasActiveFilters}
          sortKey={inventorySort.key}
          sortDirection={inventorySort.direction}
          onSort={handleSort}
          onOpenItem={handleOpenItem}
          onDisposeItem={inventoryTab === "EXPIRED" && canManage ? (item) => setDisposingLot(item) : null}
          onClearFilters={clearFilters}
          consumptionByMedicine={consumptionByMedicine}
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
          isExpiredTab={inventoryTab === "EXPIRED"}
          showFacility={inventoryTab === "EXPIRED"}
        />
      </section>
    </>
  )}

      {modalMode && modalMode !== "view" && (
        <ChoStockModal
          key={modalMode === "create" ? "create" : `${modalMode}-${selectedItem?.id || "stock"}`}
          mode={modalMode}
          selectedItem={selectedItem}
          formValues={formValues}
          inventory={inventory}
          facilities={facilities}
          medicines={medicines}
          suppliers={suppliers}
          consumptionByMedicine={consumptionByMedicine}
          error={inventoryError}
          isSaving={isSaving}
          onClose={closeModal}
          onChange={handleFieldChange}
          onPoItemChange={handlePoItemChange}
          onAddPoItem={handleAddPoItem}
          onRemovePoItem={handleRemovePoItem}
          onSubmit={handleSaveInventory}
          onEditLot={(lot) => openItemModal(lot, "edit")}
          onDisposeLot={(lot) => setDisposingLot(lot)}
          onCancelEdit={closeModal}
          canEdit={canManage}
        />
      )}

      <DisposeStockModal
        lot={disposingLot}
        isOpen={Boolean(disposingLot)}
        onClose={() => setDisposingLot(null)}
        onConfirm={async (lot, { method, remarks }) => {
          setIsDisposing(true);
          try {
            await handleDisposeStock(lot, { method, remarks });
            setDisposingLot(null);
          } finally {
            setIsDisposing(false);
          }
        }}
        isSubmitting={isDisposing}
      />

      {isReconcilingStock && (
        <BarangayStockReconciliationModal
          facility={selectedFacility}
          facilities={facilities}
          inventoryRows={inventory}
          requestRows={requestRows}
          medicines={medicines}
          onClose={() => setIsReconcilingStock(false)}
          onSave={handleSaveReconciliation}
          isSaving={isSavingReconciliation}
        />
      )}
    </AdminShell>
  );
}
