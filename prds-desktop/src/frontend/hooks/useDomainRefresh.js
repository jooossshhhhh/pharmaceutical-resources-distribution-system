import { useContext, useEffect, useRef } from "react";

import ModalContainerContext from "../context/ModalContainerContext";
import { createVisibilityCoalescedRefresher } from "@shared/utils/realtimeRefreshUtils";
import { subscribeDomainChanges } from "@shared/utils/dataRefreshBus";

/**
 * Subscribes a workspace module to one or more PRDS data domains.
 *
 * - Active tab: coalesces rapid CRUD/Realtime bursts (default 350ms) and reloads smoothly.
 * - Hidden keep-alive tab: marks itself dirty (zero wasted background queries) and
 *   refreshes immediately when the user switches back to that tab.
 */
export function useDomainRefresh(
  domains,
  onRefresh,
  { delayMs = 350, enabled = true } = {}
) {
  const modalContext = useContext(ModalContainerContext);
  const isViewActive = modalContext?.isViewActive ?? true;

  const onRefreshRef = useRef(onRefresh);
  const isViewActiveRef = useRef(isViewActive);
  const refresherRef = useRef(null);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  const domainsKey = Array.isArray(domains)
    ? domains.filter(Boolean).join("|")
    : String(domains || "");

  useEffect(() => {
    if (!enabled || !domainsKey) return undefined;

    const domainList = domainsKey.split("|");
    const refresher = createVisibilityCoalescedRefresher({
      delayMs,
      onRefresh: () => {
        if (typeof onRefreshRef.current === "function") {
          onRefreshRef.current();
        }
      },
    });
    refresher.setActive(isViewActiveRef.current);
    refresherRef.current = refresher;

    const unsubscribe = subscribeDomainChanges(domainList, () => {
      refresher.schedule();
    });

    return () => {
      unsubscribe();
      refresher.dispose();
      if (refresherRef.current === refresher) {
        refresherRef.current = null;
      }
    };
  }, [domainsKey, delayMs, enabled]);

  useEffect(() => {
    isViewActiveRef.current = isViewActive;
    refresherRef.current?.setActive(isViewActive);
  }, [isViewActive]);
}

