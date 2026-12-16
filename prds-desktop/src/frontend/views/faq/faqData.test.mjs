import assert from "node:assert/strict";
import test from "node:test";

import { WORKSPACE_ROUTE_CONFIG } from "../../routes/workspaceRouteConfig.js";
import {
  CONFUSING_TOPICS_FAQS,
  MODULE_GUIDES,
  SYSTEM_WORKFLOW_TUTORIALS,
  countTermMatchesInStrings,
  filterFaqDataset,
  getFaqCategoriesForRole,
  splitTextByHighlight,
} from "./faqData.js";

test("faqData covers all non-FAQ workspace modules with valid routes", () => {
  const documentedRoutes = new Set(MODULE_GUIDES.map((mod) => mod.route));
  const workspaceRoutes = WORKSPACE_ROUTE_CONFIG.map((r) => r.path).filter((p) => p !== "/faq");

  for (const route of workspaceRoutes) {
    assert.ok(
      documentedRoutes.has(route),
      `Expected MODULE_GUIDES to include documentation for workspace route ${route}`
    );
  }

  for (const mod of MODULE_GUIDES) {
    assert.ok(mod.functionalities.length > 0, `${mod.title} should list functionalities`);
    assert.ok(mod.howToUseSteps.length > 0, `${mod.title} should list how-to steps`);
  }

  assert.ok(SYSTEM_WORKFLOW_TUTORIALS.length >= 5);
  assert.ok(CONFUSING_TOPICS_FAQS.length >= 10);
});

test("splitTextByHighlight splits matched keywords case-insensitively and escapes regex chars", () => {
  const segments = splitTextByHighlight("Use FEFO batches before expired (R²) lot", "fefo (r²)");
  const matched = segments.filter((seg) => seg.match).map((seg) => seg.text);
  assert.deepEqual(matched, ["FEFO", "(R²)"]);
  assert.equal(
    segments.map((seg) => seg.text).join(""),
    "Use FEFO batches before expired (R²) lot"
  );
});

test("countTermMatchesInStrings counts occurrences across fields", () => {
  const count = countTermMatchesInStrings(
    ["FEFO picks earliest expiry", "FEFO prevents wastage in Dispensable stock"],
    "fefo"
  );
  assert.equal(count, 2);
});

test("filterFaqDataset filters by multi-term query, category, and role", () => {
  const result = filterFaqDataset({
    query: "paper-based manual",
    category: "all",
    role: "PHARMA_I",
  });

  assert.ok(result.totalMatches >= 2);
  assert.ok(result.keywordMatchCount > 0);
  assert.ok(result.tutorials.some((t) => t.id === "tutorial-paper-based"));
  assert.ok(result.faqs.some((f) => f.id === "faq-manual-paper-request-and-consumed"));

  const bhwRestricted = filterFaqDataset({
    query: "",
    category: "all",
    role: "BHW",
  });
  assert.equal(
    bhwRestricted.modules.some((m) => m.id === "mod-other-programs"),
    false,
    "PHARMA_II-only modules should be filtered out when filtering by BHW role"
  );

  const bhwCategories = getFaqCategoriesForRole("BHW");
  assert.equal(
    bhwCategories.find((c) => c.id === "clinical")?.label,
    "Dispensing & Patients"
  );
  assert.equal(
    bhwCategories.find((c) => c.id === "admin")?.label,
    "Logs, Notifications & Settings"
  );
});

