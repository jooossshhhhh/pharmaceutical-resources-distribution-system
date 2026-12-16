import { supabase } from "../client/supabase.js";
import { isCurrentNetworkOnline } from "./networkStatus.js";
import {
  TABLE_TO_DOMAINS,
  emitDomainChange,
  getDomainsForTable,
} from "@shared/utils/dataRefreshBus";

const REALTIME_TABLES = Object.keys(TABLE_TO_DOMAINS);

/**
 * Starts a single shared Supabase Realtime WebSocket channel for the active
 * authenticated workspace. Incoming INSERT/UPDATE/DELETE events from other
 * workstations are translated into PRDS domain events on the centralized bus.
 *
 * Returns a cleanup function that tears down the channel cleanly.
 */
export function startGlobalRealtimeHub({ userId } = {}) {
  if (!userId || !isCurrentNetworkOnline()) {
    return () => {};
  }

  let channel = supabase.channel(`prds-global-hub-${userId}`);

  for (const table of REALTIME_TABLES) {
    channel = channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table,
      },
      (payload) => {
        const domains = getDomainsForTable(table);
        if (domains.length > 0) {
          emitDomainChange(domains, {
            source: "realtime",
            table,
            eventType: payload?.eventType || "CHANGE",
          });
        }
      }
    );
  }

  channel.subscribe();

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {
      // ignore cleanup errors during shutdown
    }
  };
}

