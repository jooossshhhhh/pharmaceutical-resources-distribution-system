import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { supabase } from "@backend/client/supabase";
import { getSnapshot, STORAGE_KEYS } from "@backend/database/snapshotStore";
import {
  getNotificationData,
  updateAllOwnNotificationsReadStatus,
  updateOwnNotificationReadStatus,
} from "@backend/services/notificationService";
import {
  filterDailyHeaderNotifications,
  getLocalDateString,
  getStockAlertNavigationTarget,
  readHeaderNotificationsClearState,
  writeHeaderNotificationsClearState,
} from "@shared/utils/notificationUtils";
import { getOutboxSummaryByOwnership } from "@backend/sync/outboxQueue";
import SyncStatusBadge from "../common/SyncStatusBadge";
import SystemPreferencesModal from "./SystemPreferencesModal";
import DownloadsPopover from "./DownloadsPopover";
import OpeningFileProgressModal from "./OpeningFileProgressModal";
import {
  clearOpeningExportState,
  clearRecentExports,
  getDownloadPreferences,
  getIsExporting,
  getOpeningExportState,
  getRecentExports,
  subscribeExports,
  viewExport,
} from "../../services/downloadManager";


const HEADER_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

const HEADER_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

export default function AdminHeader({ profile, onSignOut }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [isDownloadsOpen, setIsDownloadsOpen] = useState(false);
  const [unreadExportCount, setUnreadExportCount] = useState(0);
  const [recentExportsList, setRecentExportsList] = useState(() => getRecentExports());
  const [isExportingFile, setIsExportingFile] = useState(() => getIsExporting());
  const [downloadPrefs, setDownloadPrefs] = useState(() => getDownloadPreferences());
  const [openingExport, setOpeningExport] = useState(() => getOpeningExportState());
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [logoutOutboxSummary, setLogoutOutboxSummary] = useState({
    ownPendingCount: 0,
    ownFailedCount: 0,
    otherPendingCount: 0,
    otherFailedCount: 0,
  });
  const [logoutError, setLogoutError] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [headerClearState, setHeaderClearState] = useState(() =>
    typeof window !== "undefined" && profile?.id
      ? readHeaderNotificationsClearState(window.localStorage, profile.id)
      : null
  );
  const [headerError, setHeaderError] = useState("");
  const [isUpdatingAllRead, setIsUpdatingAllRead] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [hasPendingUpdate, setHasPendingUpdate] = useState(() => {
    return Boolean(typeof window !== "undefined" && window.__PRDS_PENDING_UPDATE__);
  });

  useEffect(() => {
    const handleUpdateAvailable = () => {
      setHasPendingUpdate(true);
    };
    window.addEventListener("prds-update-available", handleUpdateAvailable);
    return () => window.removeEventListener("prds-update-available", handleUpdateAvailable);
  }, []);

  const formattedDate = useMemo(() => {
    return HEADER_DATE_FORMATTER.format(currentTime);
  }, [currentTime]);

  const handleOpenLogoutModal = async () => {
    setLogoutError("");
    setShowLogoutModal(true);
    try {
      const summary = await getOutboxSummaryByOwnership(profile?.id);
      setLogoutOutboxSummary(summary);
    } catch {
      setLogoutOutboxSummary({
        ownPendingCount: 0,
        ownFailedCount: 0,
        otherPendingCount: 0,
        otherFailedCount: 0,
      });
    }
  };

  const handleConfirmSignOut = async () => {
    setLogoutError("");
    try {
      await onSignOut();
      setShowLogoutModal(false);
    } catch (error) {
      console.warn("Logout error:", error);
      setLogoutError("Could not sign out. Check your connection and try again.");
    }
  };
  const notificationOffset = location.pathname === "/profile-settings" ? "right-16" : "right-14";
  const formattedTime = useMemo(() => {
    return HEADER_TIME_FORMATTER.format(currentTime);
  }, [currentTime]);

  useEffect(() => {
    // formattedTime displays hours and minutes only; tick on minute boundaries
    // instead of every second so AdminHeader does not re-render 60 times/minute.
    let intervalId = null;
    const now = new Date();
    const msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
    const timeoutId = window.setTimeout(() => {
      setCurrentTime(new Date());
      intervalId = window.setInterval(() => {
        setCurrentTime(new Date());
      }, 60000);
    }, Math.max(250, msUntilNextMinute));

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    const userId = profile?.id;
    const role = profile?.role;

    const timerId = window.setTimeout(() => {
      if (!isMounted) return;
      setHeaderClearState(
        typeof window !== "undefined" && userId
          ? readHeaderNotificationsClearState(window.localStorage, userId)
          : null
      );
    }, 0);

    let refreshTimerId = null;
    let isFetchingNotifications = false;
    let pendingRefetch = false;

    const loadNotifications = async () => {
      if (!userId) {
        setNotifications([]);
        return;
      }

      if (isFetchingNotifications) {
        pendingRefetch = true;
        return;
      }

      isFetchingNotifications = true;
      try {
        const { notifications: data = [] } = await getNotificationData();

        if (!isMounted) {
          return;
        }

        setNotifications(data.filter((notification) => notification.user_id === userId));
        setHeaderError("");
      } finally {
        isFetchingNotifications = false;
        if (pendingRefetch && isMounted) {
          pendingRefetch = false;
          scheduleLoadNotifications();
        }
      }
    };

    const scheduleLoadNotifications = () => {
      if (!isMounted) return;
      if (refreshTimerId !== null) {
        window.clearTimeout(refreshTimerId);
      }
      refreshTimerId = window.setTimeout(() => {
        refreshTimerId = null;
        if (isMounted) {
          loadNotifications();
        }
      }, 500);
    };

    const syncFromSnapshot = () => {
      if (!userId || !isMounted) return;
      const snapshot = getSnapshot(STORAGE_KEYS.NOTIFICATIONS, []);
      if (Array.isArray(snapshot)) {
        setNotifications(snapshot.filter((notification) => notification.user_id === userId));
      }
    };

    loadNotifications();

    window.addEventListener("prds:notifications-changed", syncFromSnapshot);
    window.addEventListener("prds:requests-changed", scheduleLoadNotifications);
    window.addEventListener("prds:inventory-changed", scheduleLoadNotifications);

    let channel = null;
    if (userId && supabase) {
      channel = supabase.channel(`header-notifications-${userId}`).on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => {
          scheduleLoadNotifications();
        }
      );

      if (role === "PHARMA_I" || role === "PHARMA_II") {
        channel = channel.on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "medicine_requests" },
          () => {
            scheduleLoadNotifications();
          }
        );
      }

      if (role === "PHARMA_II") {
        channel = channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table: "profiles" },
          () => {
            scheduleLoadNotifications();
          }
        );
      }

      channel.subscribe();
    }

    return () => {
      isMounted = false;
      window.clearTimeout(timerId);
      if (refreshTimerId !== null) {
        window.clearTimeout(refreshTimerId);
      }
      window.removeEventListener("prds:notifications-changed", syncFromSnapshot);
      window.removeEventListener("prds:requests-changed", scheduleLoadNotifications);
      window.removeEventListener("prds:inventory-changed", scheduleLoadNotifications);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [profile?.id, profile?.role]);

  useEffect(() => {
    const unsubscribe = subscribeExports((event) => {
      if (event.type === "export-registered") {
        setRecentExportsList(event.payload.allExports || []);
        setUnreadExportCount((count) => count + 1);
      } else if (event.type === "exports-cleared") {
        setRecentExportsList([]);
        setUnreadExportCount(0);
      } else if (event.type === "export-status-changed") {
        setIsExportingFile(Boolean(event.payload.isExporting));
      } else if (event.type === "preferences-changed") {
        setDownloadPrefs(event.payload);
      } else if (event.type === "export-opening-status") {
        setOpeningExport(event.payload);
      }
    });

    return () => unsubscribe();
  }, []);

  const todayDateKey = useMemo(
    () => getLocalDateString(currentTime),
    [currentTime]
  );

  const visibleHeaderNotifications = useMemo(
    () =>
      filterDailyHeaderNotifications(notifications, {
        todayKey: todayDateKey,
        clearedState: headerClearState,
      }),
    [notifications, todayDateKey, headerClearState]
  );

  const unreadCount = useMemo(
    () => visibleHeaderNotifications.filter((notification) => !notification.is_read).length,
    [visibleHeaderNotifications]
  );

  const handleMarkAllRead = async () => {
    if (!profile?.id || unreadCount === 0 || isUpdatingAllRead) {
      return;
    }

    const matchingIds = visibleHeaderNotifications
      .filter((notification) => notification.user_id === profile.id && !notification.is_read)
      .map((notification) => notification.id);

    if (matchingIds.length === 0) {
      return;
    }

    const matchingIdSet = new Set(matchingIds.map((id) => String(id)));
    setHeaderError("");
    setIsUpdatingAllRead(true);
    try {
      await updateAllOwnNotificationsReadStatus({
        profileId: profile.id,
        isRead: true,
        notificationIds: matchingIds,
      });
      setNotifications((currentNotifications) =>
        currentNotifications.map((notification) =>
          notification.user_id === profile.id && matchingIdSet.has(String(notification.id))
            ? { ...notification, is_read: true }
            : notification
        )
      );
    } catch (error) {
      setHeaderError(error.message);
    } finally {
      setIsUpdatingAllRead(false);
    }
  };

  const handleClearHeaderNotifications = () => {
    if (!profile?.id || visibleHeaderNotifications.length === 0) return;
    const latestTimestampMs = visibleHeaderNotifications.reduce((maxMs, item) => {
      const ts = new Date(item.created_at).getTime();
      return Number.isNaN(ts) ? maxMs : Math.max(maxMs, ts);
    }, Date.now());
    const nextClearState = {
      date: todayDateKey,
      clearedAt: new Date(Math.max(latestTimestampMs, Date.now())).toISOString(),
    };
    setHeaderClearState(nextClearState);
    if (typeof window !== "undefined") {
      writeHeaderNotificationsClearState(window.localStorage, profile.id, nextClearState);
    }
  };

  const handleToggleDownloads = () => {
    setIsNotificationsOpen(false);
    if (isDownloadsOpen) {
      setIsDownloadsOpen(false);
      setUnreadExportCount(0);
    } else {
      setIsDownloadsOpen(true);
      setUnreadExportCount(0);
    }
  };

  const handleCloseDownloads = () => {
    setIsDownloadsOpen(false);
    setUnreadExportCount(0);
  };

  return (
    <header className="relative z-30 flex h-13.5 items-center justify-between border-b border-[#CFDDE0] bg-[#F9FBFB] px-6 shadow-xs">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-black tracking-tight text-[#1B2B30]">
          PRDS
        </h1>
        <p className="truncate text-xs font-semibold text-[#5B7077]">
          {formattedDate}
        </p>
      </div>

      <div className="flex items-center gap-2.5">
        <SyncStatusBadge />

        <div className="hidden items-center gap-1.5 pl-1 text-xs font-semibold tabular-nums text-[#5B7077] sm:flex">
          <ClockIcon />
          <span>{formattedTime}</span>
        </div>

        <div className="hidden h-5 w-px bg-[#CFDDE0] sm:block" />

        <button
          type="button"
          onClick={() => {
            setIsDownloadsOpen(false);
            setIsNotificationsOpen((isOpen) => !isOpen);
          }}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg text-[#5B7077] transition hover:bg-[#E5EFF1] hover:text-[#1B2B30]"
          aria-label="Open notifications"
        >
          <BellIcon />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D9826B] px-1 text-[10px] font-black text-white ring-2 ring-[#F9FBFB]">
              {unreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleToggleDownloads}
          className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition cursor-pointer ${
            isDownloadsOpen
              ? "bg-[#E2F3EC] text-[#226048] ring-1 ring-[#4C9F80]/30"
              : "text-[#5B7077] hover:bg-[#E5EFF1] hover:text-[#1B2B30]"
          }`}
          aria-label="Open recent exports"
          title="Recent Exports"
        >
          <DownloadTrayIcon isExporting={isExportingFile} />
          {unreadExportCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#4C9F80] px-1 text-[10px] font-black text-white ring-2 ring-[#F9FBFB]">
              {unreadExportCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setIsNotificationsOpen(false);
            setIsDownloadsOpen(false);
            setIsPreferencesOpen(true);
          }}
          className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition cursor-pointer ${
            isPreferencesOpen
              ? "bg-[#E5EFF1] text-[#1B2B30] ring-1 ring-[#CFDDE0]"
              : "text-[#5B7077] hover:bg-[#E5EFF1] hover:text-[#1B2B30]"
          }`}
          aria-label="Open system preferences"
          title={hasPendingUpdate ? "System Preferences (Software update available!)" : "System Preferences"}
        >
          <SettingsIcon />
          {hasPendingUpdate && (
            <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 ring-2 ring-[#F9FBFB]"></span>
            </span>
          )}
        </button>

        <div className="hidden h-6 w-px bg-[#CFDDE0] sm:block" />

        <button
          type="button"
          onClick={handleOpenLogoutModal}
          className="hidden h-8 items-center gap-2 rounded-md px-2.5 text-sm font-bold text-[#5B7077] transition hover:bg-[#E5EFF1] hover:text-[#1B2B30] sm:flex cursor-pointer"
        >
          <LogoutIcon />
          Logout
        </button>
      </div>


      {isNotificationsOpen && (
        <div className={`absolute ${notificationOffset} top-12.5 z-50 w-80 overflow-hidden rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-xl shadow-slate-900/10`}>
          <div className="flex items-center justify-between gap-2 border-b border-[#CFDDE0]/60 px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="text-sm font-black text-[#1B2B30]">Notifications</p>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#D9826B] px-2 py-0.5 text-xs font-black text-white">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={isUpdatingAllRead}
                className="text-xs font-bold text-[#1F4E5A] hover:text-[#4C9F80] disabled:text-neutral-400 disabled:cursor-not-allowed transition cursor-pointer"
              >
                Mark all as read
              </button>
            )}
          </div>
          <div className="prds-modal-scrollbar max-h-81.5 overflow-y-auto px-4 pb-2 pt-2">
            {headerError && (
              <p className="mb-2 rounded-lg border border-[#D9826B]/30 bg-[#FBE9E3] px-3 py-2 text-xs font-semibold text-[#8F3F2B]">
                {headerError}
              </p>
            )}
            {visibleHeaderNotifications.length === 0 ? (
              <p className="rounded-lg bg-[#E5EFF1]/60 px-3 py-6 text-center text-sm font-semibold text-[#5B7077]">
                No notifications for today.
              </p>
            ) : (
              visibleHeaderNotifications.map((notification) => (
                <article
                  key={notification.id}
                  onClick={() => {
                    setIsNotificationsOpen(false);
                    if (!notification.is_read) {
                      updateOwnNotificationReadStatus(notification.id, true, profile?.id).catch(() => {});
                    }
                    const stockTarget = getStockAlertNavigationTarget(notification, {
                      profile,
                      facilities: getSnapshot(STORAGE_KEYS.FACILITIES, []),
                      medicines: getSnapshot(STORAGE_KEYS.MEDICINES, []),
                    });
                    if (stockTarget) {
                      navigate(stockTarget.path, { state: stockTarget.state });
                      return;
                    }
                    const titleLower = (notification.title || "").toLowerCase();
                    const msgLower = (notification.message || "").toLowerCase();
                    if (titleLower.includes("program") || msgLower.includes("program") || msgLower.includes("outreach")) {
                      navigate("/other-programs");
                    } else if (
                      titleLower.includes("registration") ||
                      msgLower.includes("account approval") ||
                      msgLower.includes("credential review")
                    ) {
                      navigate("/users");
                    } else if (titleLower.includes("request")) {
                      navigate("/requests");
                    } else if (titleLower.includes("transfer")) {
                      navigate("/stock-returns");
                    } else {
                      navigate("/notifications");
                    }
                  }}
                  className={`rounded-lg px-3 py-3 cursor-pointer transition ${
                    notification.is_read ? "hover:bg-[#E5EFF1]/50" : "bg-[#E2F3EC]/70 hover:bg-[#d6eee3]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <NotificationIcon title={notification.title} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-black text-[#1B2B30]">
                          {notification.title}
                        </p>
                        {!notification.is_read && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#4C9F80]" />
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#5B7077]">
                        {notification.message}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-[#5B7077]/70">
                        {getRelativeTime(notification.created_at)}
                      </p>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
          {visibleHeaderNotifications.length > 0 && (
            <button
              type="button"
              onClick={handleClearHeaderNotifications}
              className="w-full border-t border-[#CFDDE0] px-4 py-3 text-center text-xs font-semibold text-[#5B7077] hover:bg-[#E5EFF1] hover:text-[#1B2B30] transition cursor-pointer"
            >
              Clear notifications
            </button>
          )}
        </div>
      )}

      {showLogoutModal && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl bg-[#F9FBFB] p-6 shadow-2xl border border-[#CFDDE0] text-[#1B2B30]">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBE9E3] text-[#8F3F2B]">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-black text-[#1B2B30]">Confirm Sign Out</h3>
                <p className="mt-1 text-xs leading-5 text-[#5B7077]">
                  Are you sure you want to log out of PRDS? You will need to sign in again to access the system.
                </p>
              </div>
            </div>

            {(logoutOutboxSummary.ownPendingCount > 0 ||
              logoutOutboxSummary.ownFailedCount > 0 ||
              logoutOutboxSummary.otherPendingCount > 0 ||
              logoutOutboxSummary.otherFailedCount > 0) && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
                {(logoutOutboxSummary.ownPendingCount > 0 || logoutOutboxSummary.ownFailedCount > 0) && (
                  <p className="font-semibold">
                    You have{" "}
                    {logoutOutboxSummary.ownPendingCount + logoutOutboxSummary.ownFailedCount}{" "}
                    unsynced offline change
                    {logoutOutboxSummary.ownPendingCount + logoutOutboxSummary.ownFailedCount === 1
                      ? ""
                      : "s"}{" "}
                    queued on this device. They will remain paused until you sign back in while online.
                  </p>
                )}
                {(logoutOutboxSummary.otherPendingCount > 0 || logoutOutboxSummary.otherFailedCount > 0) && (
                  <p className={logoutOutboxSummary.ownPendingCount + logoutOutboxSummary.ownFailedCount > 0 ? "mt-1" : ""}>
                    Note:{" "}
                    {logoutOutboxSummary.otherPendingCount + logoutOutboxSummary.otherFailedCount}{" "}
                    queued change
                    {logoutOutboxSummary.otherPendingCount + logoutOutboxSummary.otherFailedCount === 1
                      ? ""
                      : "s"}{" "}
                    from another terminal user are also waiting on this device.
                  </p>
                )}
              </div>
            )}

            {logoutError && (
              <p className="mt-4 text-xs font-semibold text-[#8F3F2B]" role="alert">
                {logoutError}
              </p>
            )}

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowLogoutModal(false)}
                className="btn-secondary px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSignOut}
                className="flex items-center gap-2 rounded-xl bg-[#D9826B] px-4.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#8F3F2B] transition-colors cursor-pointer"
              >
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      <DownloadsPopover
        isOpen={isDownloadsOpen}
        onClose={handleCloseDownloads}
        exports={recentExportsList}
        isExporting={isExportingFile}
        openingExport={openingExport}
        downloadPath={downloadPrefs.downloadPath}
        onClear={() => {
          clearRecentExports();
          setRecentExportsList([]);
          setIsDownloadsOpen(false);
          setUnreadExportCount(0);
        }}
      />

      <OpeningFileProgressModal
        openingState={openingExport}
        onClose={() => clearOpeningExportState()}
        onRetry={() => {
          if (openingExport?.exportItem) {
            viewExport(openingExport.exportItem, {
              forceOpenWith: openingExport.forceOpenWith,
            });
          }
        }}
      />

      <SystemPreferencesModal
        isOpen={isPreferencesOpen}
        onClose={() => setIsPreferencesOpen(false)}
      />
    </header>
  );
}

function getRelativeTime(dateString) {
  if (!dateString) {
    return "";
  }

  const diffMs = Date.now() - new Date(dateString).getTime();
  const diffMinutes = Math.max(1, Math.round(diffMs / 60000));

  if (diffMinutes < 60) {
    return `${diffMinutes} min ago`;
  }

  const diffHours = Math.round(diffMinutes / 60);

  if (diffHours < 24) {
    return `${diffHours} hr ago`;
  }

  return `${Math.round(diffHours / 24)} d ago`;
}

function NotificationIcon({ title }) {
  const normalizedTitle = title?.toLowerCase() || "";
  const isRegistration =
    normalizedTitle.includes("registration") ||
    normalizedTitle.includes("pending approval") ||
    normalizedTitle.includes("account approved") ||
    normalizedTitle.includes("account deactivated");
  const isRequest = !isRegistration && normalizedTitle.includes("request");
  const isTransfer = normalizedTitle.includes("transfer");
  const isProgram = normalizedTitle.includes("program") || normalizedTitle.includes("outreach");
  const tone = isTransfer
    ? "bg-emerald-100 text-emerald-600"
    : isRegistration
      ? "bg-[#E3EEF5] text-[#1F4E5A]"
      : isRequest
        ? "bg-orange-100 text-orange-600"
        : isProgram
          ? "bg-amber-100 text-amber-700"
          : "bg-red-50 text-red-500";

  return (
    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone}`}>
      <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
        {isTransfer ? (
          <>
            <circle cx="12" cy="12" r="8" />
            <path d="M9 12h6M13 9l3 3-3 3" />
          </>
        ) : isRegistration ? (
          <>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M19 8v6M22 11h-6" />
          </>
        ) : isRequest ? (
          <>
            <path d="M7 3h8l4 4v14H7V3Z" />
            <path d="M14 3v5h5M10 13h6M10 17h4" />
          </>
        ) : isProgram ? (
          <>
            <path d="M8 2v4M16 2v4M3 10h18" />
            <rect x="3" y="4" width="18" height="18" rx="2" />
          </>
        ) : (
          <>
            <path d="M12 9v4M12 17h.01" />
            <path d="M10.3 4.3 2.7 17.5A2 2 0 0 0 4.4 20h15.2a2 2 0 0 0 1.7-2.5L13.7 4.3a2 2 0 0 0-3.4 0Z" />
          </>
        )}
      </svg>
    </span>
  );
}

function BellIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" viewBox="0 0 24 24">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 text-[#5B7077]"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" viewBox="0 0 24 24">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" viewBox="0 0 24 24">
      <path d="M10 17l5-5-5-5" />
      <path d="M15 12H3" />
      <path d="M21 4v16" />
    </svg>
  );
}

function DownloadTrayIcon({ isExporting }) {
  if (isExporting) {
    return (
      <svg className="h-5 w-5 animate-bounce text-[#4C9F80]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
    );
  }

  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" viewBox="0 0 24 24">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

