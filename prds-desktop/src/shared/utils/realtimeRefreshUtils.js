/**
 * Creates a visibility-aware debounced refresh coordinator for keep-alive
 * workspace modules so bursts of Realtime or DOM events coalesce cleanly and
 * hidden tabs defer network reloads until they regain focus.
 */
export function createVisibilityCoalescedRefresher({
  onRefresh,
  delayMs = 350,
} = {}) {
  let isActive = true;
  let dirty = false;
  let disposed = false;
  let timerId = null;

  const clearPendingTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const triggerRefresh = () => {
    if (disposed || typeof onRefresh !== "function") return;
    dirty = false;
    onRefresh();
  };

  return {
    schedule() {
      if (disposed) return;
      if (!isActive) {
        dirty = true;
        clearPendingTimer();
        return;
      }

      clearPendingTimer();
      timerId = setTimeout(() => {
        timerId = null;
        if (!disposed && isActive) {
          triggerRefresh();
        }
      }, delayMs);
    },

    setActive(nextActive) {
      const normalized = Boolean(nextActive);
      const wasActive = isActive;
      isActive = normalized;

      if (!isActive) {
        clearPendingTimer();
        return;
      }

      if (!wasActive && dirty && !disposed) {
        clearPendingTimer();
        triggerRefresh();
      }
    },

    getState() {
      return {
        isActive,
        dirty,
        disposed,
        hasPendingTimer: timerId !== null,
      };
    },

    dispose() {
      disposed = true;
      dirty = false;
      clearPendingTimer();
    },
  };
}

