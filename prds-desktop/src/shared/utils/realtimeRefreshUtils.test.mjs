import test from "node:test";
import assert from "node:assert/strict";

import { createVisibilityCoalescedRefresher } from "./realtimeRefreshUtils.js";

test("createVisibilityCoalescedRefresher coalesces bursts while active", async () => {
  let refreshCount = 0;
  const refresher = createVisibilityCoalescedRefresher({
    onRefresh: () => {
      refreshCount += 1;
    },
    delayMs: 25,
  });

  refresher.schedule();
  refresher.schedule();
  refresher.schedule();

  assert.equal(refresher.getState().hasPendingTimer, true);
  assert.equal(refreshCount, 0);

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(refreshCount, 1);
  refresher.dispose();
});

test("createVisibilityCoalescedRefresher defers hidden refreshes until view becomes active", async () => {
  let refreshCount = 0;
  const refresher = createVisibilityCoalescedRefresher({
    onRefresh: () => {
      refreshCount += 1;
    },
    delayMs: 20,
  });

  refresher.setActive(false);
  refresher.schedule();
  refresher.schedule();

  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(refreshCount, 0);
  assert.equal(refresher.getState().dirty, true);

  refresher.setActive(true);
  assert.equal(refreshCount, 1);
  assert.equal(refresher.getState().dirty, false);

  refresher.dispose();
});

test("createVisibilityCoalescedRefresher ignores scheduled refreshes after dispose", async () => {
  let refreshCount = 0;
  const refresher = createVisibilityCoalescedRefresher({
    onRefresh: () => {
      refreshCount += 1;
    },
    delayMs: 20,
  });

  refresher.schedule();
  refresher.dispose();

  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(refreshCount, 0);
});

