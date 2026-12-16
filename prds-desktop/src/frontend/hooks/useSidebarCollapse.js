import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "prds-sidebar-collapsed";

let globalSidebarCollapsed = (() => {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
})();

const listeners = new Set();

export function setSidebarCollapsedGlobally(collapsed) {
  globalSidebarCollapsed = Boolean(collapsed);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, String(globalSidebarCollapsed));
    }
  } catch {
    // Storage unavailable — ignore.
  }
  listeners.forEach((listener) => {
    try {
      listener(globalSidebarCollapsed);
    } catch {
      // Listener failed — ignore.
    }
  });
}

export function toggleSidebarCollapsedGlobally() {
  setSidebarCollapsedGlobally(!globalSidebarCollapsed);
}

export function useSidebarCollapse() {
  const [isCollapsed, setIsCollapsed] = useState(globalSidebarCollapsed);

  useEffect(() => {
    const handleChange = (val) => {
      setIsCollapsed(val);
    };
    listeners.add(handleChange);
    const timer = setTimeout(() => {
      setIsCollapsed(globalSidebarCollapsed);
    }, 0);
    return () => {
      clearTimeout(timer);
      listeners.delete(handleChange);
    };
  }, []);

  const toggleCollapsed = useCallback(() => {
    toggleSidebarCollapsedGlobally();
  }, []);

  return [isCollapsed, toggleCollapsed];
}

export default useSidebarCollapse;
