/**
 * Centralized PRDS Domain Refresh Bus
 *
 * Unifies local CRUD invalidation (works 100% offline & online with 0ms latency)
 * and remote Supabase Realtime updates across keep-alive workspace modules.
 *
 * Uses the existing `prds:<domain>-changed` CustomEvent naming so legacy
 * `window.addEventListener("prds:...")` listeners continue to work seamlessly.
 */

export const PRDS_DOMAINS = Object.freeze({
  MEDICINES: "medicines",
  FACILITIES: "facilities",
  INVENTORY: "inventory",
  REQUESTS: "requests",
  DISPENSING: "dispensing",
  STOCK_RETURNS: "stock-returns",
  OTHER_PROGRAMS: "other-programs",
  PATIENTS: "patients",
  USERS: "users",
  NOTIFICATIONS: "notifications",
  FORECASTING: "forecasting",
  ACTIVITY_LOGS: "activity-logs",
  RECONCILIATION: "reconciliation",
});

const DOMAIN_ALIASES = Object.freeze({
  medicine: PRDS_DOMAINS.MEDICINES,
  medicines: PRDS_DOMAINS.MEDICINES,
  facility: PRDS_DOMAINS.FACILITIES,
  facilities: PRDS_DOMAINS.FACILITIES,
  inventory: PRDS_DOMAINS.INVENTORY,
  facility_medicine_thresholds: PRDS_DOMAINS.INVENTORY,
  thresholds: PRDS_DOMAINS.INVENTORY,
  request: PRDS_DOMAINS.REQUESTS,
  requests: PRDS_DOMAINS.REQUESTS,
  medicine_requests: PRDS_DOMAINS.REQUESTS,
  dispensing: PRDS_DOMAINS.DISPENSING,
  medicine_dispensing: PRDS_DOMAINS.DISPENSING,
  stock_return: PRDS_DOMAINS.STOCK_RETURNS,
  stock_returns: PRDS_DOMAINS.STOCK_RETURNS,
  "stock-returns": PRDS_DOMAINS.STOCK_RETURNS,
  other_program: PRDS_DOMAINS.OTHER_PROGRAMS,
  other_programs: PRDS_DOMAINS.OTHER_PROGRAMS,
  "other-programs": PRDS_DOMAINS.OTHER_PROGRAMS,
  patient: PRDS_DOMAINS.PATIENTS,
  patients: PRDS_DOMAINS.PATIENTS,
  user: PRDS_DOMAINS.USERS,
  users: PRDS_DOMAINS.USERS,
  profile: PRDS_DOMAINS.USERS,
  profiles: PRDS_DOMAINS.USERS,
  notification: PRDS_DOMAINS.NOTIFICATIONS,
  notifications: PRDS_DOMAINS.NOTIFICATIONS,
  forecast: PRDS_DOMAINS.FORECASTING,
  forecasting: PRDS_DOMAINS.FORECASTING,
  activity_log: PRDS_DOMAINS.ACTIVITY_LOGS,
  activity_logs: PRDS_DOMAINS.ACTIVITY_LOGS,
  "activity-logs": PRDS_DOMAINS.ACTIVITY_LOGS,
  reconciliation: PRDS_DOMAINS.RECONCILIATION,
});

/**
 * Maps PostgreSQL public table names to the PRDS UI domains that should refresh
 * when a remote Supabase Realtime INSERT/UPDATE/DELETE occurs.
 */
export const TABLE_TO_DOMAINS = Object.freeze({
  medicines: [PRDS_DOMAINS.MEDICINES, PRDS_DOMAINS.INVENTORY],
  facilities: [PRDS_DOMAINS.FACILITIES],
  inventory: [PRDS_DOMAINS.INVENTORY],
  facility_medicine_thresholds: [PRDS_DOMAINS.INVENTORY],
  medicine_requests: [PRDS_DOMAINS.REQUESTS, PRDS_DOMAINS.INVENTORY],
  medicine_dispensing: [PRDS_DOMAINS.DISPENSING, PRDS_DOMAINS.INVENTORY],
  stock_returns: [PRDS_DOMAINS.STOCK_RETURNS, PRDS_DOMAINS.INVENTORY],
  other_programs: [PRDS_DOMAINS.OTHER_PROGRAMS, PRDS_DOMAINS.INVENTORY],
  patients: [PRDS_DOMAINS.PATIENTS],
  profiles: [PRDS_DOMAINS.USERS],
  notifications: [PRDS_DOMAINS.NOTIFICATIONS],
  activity_logs: [PRDS_DOMAINS.ACTIVITY_LOGS],
  forecasting: [PRDS_DOMAINS.FORECASTING],
});

export function normalizeDomain(domain) {
  if (!domain || typeof domain !== "string") return null;
  const cleaned = domain.trim().toLowerCase();
  return DOMAIN_ALIASES[cleaned] || cleaned;
}

export function getDomainEventName(domain) {
  const normalized = normalizeDomain(domain);
  return normalized ? `prds:${normalized}-changed` : null;
}

export function getDomainsForTable(tableName) {
  if (!tableName || typeof tableName !== "string") return [];
  const key = tableName.trim().toLowerCase();
  return TABLE_TO_DOMAINS[key] || [];
}

/**
 * Emit a change event for one or more PRDS domains.
 * Safe to call in both browser/Tauri and Node test environments.
 */
export function emitDomainChange(domains, detail = {}) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return [];
  }

  const list = Array.isArray(domains) ? domains : [domains];
  const uniqueEventNames = new Set();

  for (const item of list) {
    const eventName = getDomainEventName(item);
    if (eventName) uniqueEventNames.add(eventName);
  }

  const dispatched = [];
  const timestamp = Date.now();

  for (const eventName of uniqueEventNames) {
    const payload = {
      ...detail,
      eventName,
      timestamp,
    };
    const event =
      typeof CustomEvent === "function"
        ? new CustomEvent(eventName, { detail: payload })
        : { type: eventName, detail: payload };
    window.dispatchEvent(event);
    dispatched.push(eventName);
  }

  return dispatched;
}

/**
 * Subscribe to one or more PRDS domains.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeDomainChanges(domains, listener) {
  if (
    typeof window === "undefined" ||
    typeof window.addEventListener !== "function" ||
    typeof listener !== "function"
  ) {
    return () => {};
  }

  const list = Array.isArray(domains) ? domains : [domains];
  const eventNames = Array.from(
    new Set(list.map(getDomainEventName).filter(Boolean))
  );

  for (const eventName of eventNames) {
    window.addEventListener(eventName, listener);
  }

  return () => {
    for (const eventName of eventNames) {
      window.removeEventListener(eventName, listener);
    }
  };
}

