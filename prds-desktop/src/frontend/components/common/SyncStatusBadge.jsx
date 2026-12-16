import { useCallback, useEffect, useState } from "react";
import { useNetworkStatus } from "@backend/sync/networkStatus";
import {
  getFailedMutationCount,
  getOutboxSummaryByOwnership,
  refreshPendingCount,
  subscribeOutboxQueue,
  subscribeQueueCount,
} from "@backend/sync/outboxQueue";
import { subscribeSyncStatus } from "@backend/sync/syncManager";
import { getFriendlySyncTooltip } from "@backend/sync/syncUtils";
import { useAuth } from "@frontend/context/useAuth";
import SyncOutboxModal from "../layout/SyncOutboxModal";

export default function SyncStatusBadge() {
  const isOnline = useNetworkStatus();
  const { supabaseUser, profile } = useAuth();
  const authUserId = supabaseUser?.id || profile?.id || null;
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [otherTerminalPendingCount, setOtherTerminalPendingCount] = useState(0);
  const [syncState, setSyncState] = useState({ status: "IDLE" });
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const refreshCounts = useCallback(async ({ includePending = true } = {}) => {
    try {
      const [failed, ownership, pending] = await Promise.all([
        getFailedMutationCount(),
        getOutboxSummaryByOwnership(authUserId),
        includePending ? refreshPendingCount({ notifyOutbox: false }) : Promise.resolve(null),
      ]);
      setFailedCount(failed);
      setOtherTerminalPendingCount((ownership?.otherPendingCount || 0) + (ownership?.otherFailedCount || 0));
      if (pending !== null) {
        setPendingCount(pending);
      }
    } catch {
      setFailedCount(0);
      setOtherTerminalPendingCount(0);
      if (includePending) {
        setPendingCount(0);
      }
    }
  }, [authUserId]);

  useEffect(() => {
    const unsubQueue = subscribeQueueCount(setPendingCount);
    const unsubSync = subscribeSyncStatus(setSyncState);
    // Outbox queue changes already update pending count via subscribeQueueCount;
    // only refresh failed count here so listener notifications cannot recurse.
    const unsubOutbox = subscribeOutboxQueue(() => {
      refreshCounts({ includePending: false });
    });
    const timer = setTimeout(() => {
      refreshCounts({ includePending: true });
    }, 0);

    return () => {
      clearTimeout(timer);
      unsubQueue();
      unsubSync();
      unsubOutbox();
    };
  }, [authUserId, refreshCounts]);

  const handleClickBadge = () => {
    setIsDrawerOpen(true);
  };

  const isSyncing = syncState.status === "SYNCING";

  const baseTooltip = getFriendlySyncTooltip({
    isOnline,
    isSyncing,
    syncStatus: syncState.status,
    error: syncState.error,
    pendingCount,
    lastSyncTime: syncState.lastSyncTime,
  });
  const tooltip =
    otherTerminalPendingCount > 0
      ? `${baseTooltip} Another user has ${otherTerminalPendingCount} queued change${otherTerminalPendingCount === 1 ? "" : "s"} waiting on this terminal.`
      : baseTooltip;

  const pillBaseClass =
    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer";

  return (
    <>
      <div className="relative inline-flex items-center">
        {!isOnline ? (
          <button
            type="button"
            onClick={handleClickBadge}
            className={`${pillBaseClass} border-[#D9826B]/35 bg-[#FBE9E3] text-[#8F3F2B] hover:bg-[#F7DDD3]`}
            title={`${tooltip} (Click to open Outbox monitor)`}
          >
            <span className="h-2 w-2 rounded-full bg-[#D9826B] animate-pulse" />
            <span>Offline</span>
            {failedCount > 0 ? (
              <span className="rounded-full bg-[#D9826B] px-1.5 py-0.2 text-[11px] font-bold text-white">
                {failedCount} failed
              </span>
            ) : pendingCount > 0 ? (
              <span className="rounded-full border border-[#D9826B]/30 bg-white/70 px-1.5 py-0.2 text-[11px] font-semibold text-[#8F3F2B]">
                {pendingCount} queued
              </span>
            ) : null}
          </button>
        ) : isSyncing ? (
          <button
            type="button"
            onClick={handleClickBadge}
            className={`${pillBaseClass} border-[#34769B]/30 bg-[#E3EEF5] text-[#1F4A66] hover:bg-[#D7E7F1]`}
            title={`${tooltip} (Click to open Outbox monitor)`}
          >
            <span className="h-2 w-2 rounded-full bg-[#34769B] animate-ping" />
            <span>Syncing...</span>
          </button>
        ) : failedCount > 0 || syncState.status === "ERROR" ? (
          <button
            type="button"
            onClick={handleClickBadge}
            className={`${pillBaseClass} border-[#D9826B]/40 bg-[#FBE9E3] text-[#8F3F2B] hover:bg-[#F7DDD3]`}
            title={`${tooltip} (Click to inspect sync issues)`}
          >
            <span className="h-2 w-2 rounded-full bg-[#D9826B]" />
            <span>{failedCount > 0 ? `${failedCount} sync issue${failedCount === 1 ? "" : "s"}` : "Sync issue"}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClickBadge}
            className={`${pillBaseClass} border-[#4C9F80]/30 bg-[#EDF7F2] text-[#1E5842] hover:border-[#4C9F80]/50 hover:bg-[#E1F2EA]`}
            title={`${tooltip} (Click to open Outbox monitor)`}
          >
            <span className="h-2 w-2 rounded-full bg-[#4C9F80]" />
            <span>Online</span>
            {pendingCount > 0 ? (
              <span className="rounded-full border border-[#D9826B]/30 bg-[#FBE9E3] px-1.5 py-0.2 text-[11px] font-semibold text-[#8F3F2B]">
                {pendingCount} syncing
              </span>
            ) : otherTerminalPendingCount > 0 ? (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[11px] font-semibold text-amber-800">
                {otherTerminalPendingCount} other queued
              </span>
            ) : (
              <>
                <span aria-hidden="true" className="text-[#4C9F80]/70">
                  ·
                </span>
                <span>Synced</span>
              </>
            )}
          </button>
        )}
      </div>

      <SyncOutboxModal
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
      />
    </>
  );
}

