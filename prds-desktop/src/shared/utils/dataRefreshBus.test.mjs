import assert from "node:assert/strict";
import test from "node:test";

import {
  PRDS_DOMAINS,
  emitDomainChange,
  getDomainEventName,
  getDomainsForTable,
  normalizeDomain,
  subscribeDomainChanges,
} from "./dataRefreshBus.js";

test("normalizes domain aliases and table names to canonical event names", () => {
  assert.equal(normalizeDomain("medicines"), PRDS_DOMAINS.MEDICINES);
  assert.equal(normalizeDomain("stock_returns"), PRDS_DOMAINS.STOCK_RETURNS);
  assert.equal(normalizeDomain("other_programs"), PRDS_DOMAINS.OTHER_PROGRAMS);
  assert.equal(normalizeDomain("activity_logs"), PRDS_DOMAINS.ACTIVITY_LOGS);
  assert.equal(getDomainEventName("medicines"), "prds:medicines-changed");
  assert.equal(getDomainEventName("stock_returns"), "prds:stock-returns-changed");
});

test("maps PostgreSQL tables to dependent UI domains", () => {
  assert.deepEqual(getDomainsForTable("medicines"), ["medicines", "inventory"]);
  assert.deepEqual(getDomainsForTable("medicine_requests"), ["requests", "inventory"]);
  assert.deepEqual(getDomainsForTable("facilities"), ["facilities"]);
  assert.deepEqual(getDomainsForTable("unknown_table"), []);
});

test("emitDomainChange dispatches deduplicated events and subscribeDomainChanges cleans up", () => {
  const listeners = new Map();
  const prevWindow = globalThis.window;

  globalThis.window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const fns = listeners.get(evt.type);
      if (fns) {
        for (const fn of fns) fn(evt);
      }
      return true;
    },
  };

  try {
    const received = [];
    const unsubscribe = subscribeDomainChanges(["medicines", "facilities"], (evt) => {
      received.push(evt.type);
    });

    const dispatched = emitDomainChange(["medicines", "medicine", "facilities"], {
      action: "create",
    });
    assert.deepEqual(dispatched, ["prds:medicines-changed", "prds:facilities-changed"]);
    assert.deepEqual(received, ["prds:medicines-changed", "prds:facilities-changed"]);

    unsubscribe();
    emitDomainChange("medicines");
    assert.equal(received.length, 2);
  } finally {
    globalThis.window = prevWindow;
  }
});

