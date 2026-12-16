import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  HelpCircle,
  Layers,
  Lightbulb,
  Search,
  Sparkles,
  X,
} from "lucide-react";

import AdminShell from "../../components/layout/AdminShell";
import { useAuth } from "../../context/useAuth";
import { logoutUser } from "@backend/services/auth/authService";
import { formatDateTime } from "@shared/utils/dashboardUtils";
import { WORKSPACE_ROUTE_CONFIG, isRouteAuthorized } from "../../routes/workspaceRouteConfig";
import {
  getFaqCategoriesForRole,
  filterFaqDataset,
  splitTextByHighlight,
  tokenizeFaqSearch,
} from "./faqData";

function HighlightedText({ text, query, className = "" }) {
  const segments = useMemo(() => splitTextByHighlight(text, query), [text, query]);

  if (!query || !query.trim()) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={className}>
      {segments.map((part, idx) =>
        part.match ? (
          <mark
            key={`${idx}-${part.text}`}
            className="rounded bg-amber-200/95 px-1 py-0.5 font-extrabold text-[#1B2B30] ring-1 ring-amber-300/80"
          >
            {part.text}
          </mark>
        ) : (
          <span key={`${idx}-${part.text}`}>{part.text}</span>
        )
      )}
    </span>
  );
}

export default function FaqModule() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const searchInputRef = useRef(null);
  const today = useMemo(() => formatDateTime(new Date()), []);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [manualExpandedIds, setManualExpandedIds] = useState(() => new Set());

  const activeRole = profile?.role || "ALL";
  const categories = useMemo(() => getFaqCategoriesForRole(activeRole), [activeRole]);
  const hasSearchQuery = tokenizeFaqSearch(searchQuery).length > 0;

  const filtered = useMemo(
    () =>
      filterFaqDataset({
        query: searchQuery,
        category: selectedCategory,
        role: activeRole,
      }),
    [searchQuery, selectedCategory, activeRole]
  );

  // During active keyword search, expand all matching items so highlighted text is immediately visible
  const isExpanded = useCallback(
    (id) => (hasSearchQuery ? true : manualExpandedIds.has(id)),
    [hasSearchQuery, manualExpandedIds]
  );

  const toggleItem = useCallback((id) => {
    setManualExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const clearFilters = useCallback(() => {
    setSearchQuery("");
    setSelectedCategory("all");
    searchInputRef.current?.focus();
  }, []);

  // Support Ctrl+K / "/" focus shortcut inside the FAQ module when convenient
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && searchQuery) {
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [searchQuery]);

  const canOpenRoute = useCallback(
    (routePath) => {
      const routeConfig = WORKSPACE_ROUTE_CONFIG.find((r) => r.path === routePath);
      return isRouteAuthorized(routeConfig, profile?.role);
    },
    [profile?.role]
  );

  return (
    <AdminShell currentDateTime={today} profile={profile} onSignOut={logoutUser}>
      <div className="w-full max-w-[1220px] space-y-5 pb-10">
        {/* Top Hero Banner */}
        <section className="rounded-2xl border border-[#CFDDE0] bg-gradient-to-br from-[#1F4E5A] via-[#245866] to-[#1A4350] p-6 text-white shadow-sm">
          <div className="space-y-2">
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold text-white transition hover:bg-white/20"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </Link>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
              PRDS Help Center &amp; FAQ
            </h1>
            <p className="max-w-3xl text-sm font-medium text-[#D5E5E8] leading-relaxed">
              Step-by-step tutorials, module guides, and answers to common questions across the system.
            </p>
          </div>
        </section>

        {/* Search Bar & Category Filters */}
        <section className="rounded-2xl border border-[#CFDDE0] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#5B7077]" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any keyword, module, button, or confusing rule (e.g., FEFO, paper-based, passcode, void, slope, on order)..."
                aria-label="Search FAQ and tutorials"
                className="h-11.5 w-full rounded-xl border border-[#CFDDE0] bg-[#F9FBFB] pl-10.5 pr-24 text-sm font-semibold text-[#1B2B30] placeholder:font-normal placeholder:text-[#5B7077]/75 outline-none transition focus:border-[#1F4E5A] focus:bg-white focus:ring-2 focus:ring-[#1F4E5A]/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-lg border border-[#CFDDE0] bg-white px-2.5 py-1 text-xs font-bold text-[#5B7077] hover:bg-[#E5EFF1] hover:text-[#1B2B30] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>

            {hasSearchQuery && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-bold text-amber-900">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                {filtered.totalMatches} {filtered.totalMatches === 1 ? "result" : "results"} ·{" "}
                {filtered.keywordMatchCount} {filtered.keywordMatchCount === 1 ? "match" : "matches"}
              </span>
            )}
          </div>

          {/* Category Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E5EFF1] pt-3.5">
            {categories.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "bg-[#1F4E5A] text-white shadow-xs"
                      : "bg-[#E5EFF1]/70 text-[#5B7077] hover:bg-[#E5EFF1] hover:text-[#1B2B30]"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Empty State */}
        {filtered.totalMatches === 0 && (
          <section className="rounded-2xl border border-[#CFDDE0] bg-white p-10 text-center shadow-xs space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E5EFF1] text-[#1F4E5A]">
              <HelpCircle className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-black text-[#1B2B30]">
              No matching tutorials or FAQs found
            </h2>
            <p className="mx-auto max-w-md text-sm text-[#5B7077]">
              Try searching a single keyword like{" "}
              <strong className="text-[#1B2B30]">FEFO</strong>,{" "}
              <strong className="text-[#1B2B30]">Passcode</strong>,{" "}
              <strong className="text-[#1B2B30]">Paper-Based</strong>,{" "}
              <strong className="text-[#1B2B30]">Void</strong>, or reset your filters.
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#1F4E5A] px-4 py-2 text-xs font-black text-white hover:bg-[#1A4350] transition cursor-pointer"
            >
              Reset Search &amp; Filters
            </button>
          </section>
        )}

        {/* SECTION 1: SYSTEM WORKFLOW & ROLE TUTORIALS */}
        {filtered.tutorials.length > 0 && (
          <section id="faq-section-tutorials" className="space-y-3 scroll-mt-4">
            <div className="flex items-center gap-2.5 px-1">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E3EEF5] text-[#1F4A66]">
                <Compass className="h-4.5 w-4.5" />
              </span>
              <h2 className="text-lg font-black text-[#1B2B30]">
                System &amp; Role Tutorials
              </h2>
            </div>

            <div className="space-y-3">
              {filtered.tutorials.map((tutorial) => {
                const open = isExpanded(tutorial.id);
                return (
                  <article
                    key={tutorial.id}
                    className="overflow-hidden rounded-2xl border border-[#CFDDE0] bg-white shadow-2xs transition hover:border-[#34769B]/50"
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(tutorial.id)}
                      aria-expanded={open}
                      className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition hover:bg-[#F9FBFB] cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <span className="inline-flex items-center rounded-full bg-[#E3EEF5] px-2.5 py-0.5 text-[11px] font-black text-[#1F4A66]">
                          <HighlightedText text={tutorial.badge} query={searchQuery} />
                        </span>
                        <h3 className="text-base font-black text-[#1B2B30]">
                          <HighlightedText text={tutorial.title} query={searchQuery} />
                        </h3>
                        <p className="text-xs font-medium text-[#5B7077]">
                          <HighlightedText text={tutorial.subtitle} query={searchQuery} />
                        </p>
                      </div>
                      <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#CFDDE0] bg-white text-[#5B7077]">
                        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </span>
                    </button>

                    {open && (
                      <div className="border-t border-[#E5EFF1] bg-[#F9FBFB]/60 px-5 py-4 space-y-4">
                        <ol className="space-y-3">
                          {tutorial.steps.map((step, index) => (
                            <li
                              key={`${tutorial.id}-step-${index}`}
                              className="flex gap-3 rounded-xl border border-[#E5EFF1] bg-white p-3.5"
                            >
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1F4E5A] text-xs font-black text-white">
                                {index + 1}
                              </span>
                              <div className="space-y-1">
                                <p className="text-xs font-black text-[#1B2B30]">
                                  <HighlightedText text={step.heading} query={searchQuery} />
                                </p>
                                <p className="text-xs leading-relaxed text-[#42474e]">
                                  <HighlightedText text={step.detail} query={searchQuery} />
                                </p>
                              </div>
                            </li>
                          ))}
                        </ol>

                        {tutorial.tips?.map((tip, tipIdx) => (
                          <div
                            key={`${tutorial.id}-tip-${tipIdx}`}
                            className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-[#E8F5F1] px-4 py-3 text-xs text-[#226048]"
                          >
                            <Lightbulb className="h-4 w-4 shrink-0 mt-0.5 text-[#007f5f]" />
                            <p className="font-semibold leading-relaxed">
                              <HighlightedText text={tip} query={searchQuery} />
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* SECTION 2: CONFUSING PARTS & IMPORTANT SYSTEM RULES */}
        {filtered.faqs.length > 0 && (
          <section id="faq-section-confusing" className="space-y-3 scroll-mt-4 pt-2">
            <div className="flex items-center gap-2.5 px-1">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 border border-amber-200 text-amber-700">
                <HelpCircle className="h-4.5 w-4.5" />
              </span>
              <h2 className="text-lg font-black text-[#1B2B30]">
                Confusing Parts &amp; System Rules
              </h2>
            </div>

            <div className="space-y-3">
              {filtered.faqs.map((faq) => {
                const open = isExpanded(faq.id);
                return (
                  <article
                    key={faq.id}
                    className="overflow-hidden rounded-2xl border border-[#CFDDE0] bg-white shadow-2xs transition hover:border-amber-300"
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(faq.id)}
                      aria-expanded={open}
                      className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition hover:bg-[#F9FBFB] cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <h3 className="text-sm sm:text-base font-black text-[#1B2B30]">
                          <HighlightedText text={faq.question} query={searchQuery} />
                        </h3>
                        <p className="text-xs font-semibold text-[#226048] bg-[#E8F5F1]/80 inline-block rounded-lg px-2.5 py-1 border border-[#4C9F80]/20">
                          <HighlightedText text={faq.shortAnswer} query={searchQuery} />
                        </p>
                      </div>
                      <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#CFDDE0] bg-white text-[#5B7077]">
                        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </span>
                    </button>

                    {open && (
                      <div className="border-t border-[#E5EFF1] bg-[#F9FBFB]/60 px-5 py-4 space-y-3">
                        <ul className="space-y-2">
                          {faq.details.map((line, lineIdx) => (
                            <li
                              key={`${faq.id}-detail-${lineIdx}`}
                              className="flex items-start gap-2.5 text-xs leading-relaxed text-[#374151]"
                            >
                              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#4C9F80]" />
                              <span>
                                <HighlightedText text={line} query={searchQuery} />
                              </span>
                            </li>
                          ))}
                        </ul>

                        {faq.callout && (
                          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
                            <Lightbulb className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                            <p className="font-semibold leading-relaxed">
                              <HighlightedText text={faq.callout} query={searchQuery} />
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* SECTION 3: MODULE-BY-MODULE USER MANUAL */}
        {filtered.modules.length > 0 && (
          <section id="faq-section-modules" className="space-y-3 scroll-mt-4 pt-2">
            <div className="flex items-center gap-2.5 px-1">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E8F5F1] text-[#226048]">
                <Layers className="h-4.5 w-4.5" />
              </span>
              <h2 className="text-lg font-black text-[#1B2B30]">
                Module Guides
              </h2>
            </div>

            <div className="space-y-3">
              {filtered.modules.map((mod) => {
                const open = isExpanded(mod.id);
                const authorized = canOpenRoute(mod.route);
                return (
                  <article
                    key={mod.id}
                    id={mod.id}
                    className="overflow-hidden rounded-2xl border border-[#CFDDE0] bg-white shadow-2xs scroll-mt-4 transition hover:border-[#4C9F80]/60"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4">
                      <button
                        type="button"
                        onClick={() => toggleItem(mod.id)}
                        aria-expanded={open}
                        className="flex-1 text-left cursor-pointer space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-black text-[#1B2B30]">
                            <HighlightedText text={mod.title} query={searchQuery} />
                          </h3>
                          <span className="rounded-md bg-[#E5EFF1] px-2 py-0.5 text-[11px] font-bold text-[#1F4A66]">
                            <HighlightedText text={mod.roleLabel} query={searchQuery} />
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[#5B7077]">
                          <HighlightedText text={mod.summary} query={searchQuery} />
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                        {authorized && mod.route && (
                          <button
                            type="button"
                            onClick={() => navigate(mod.route)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#c2e7da] bg-[#f0fdf9] px-2.5 text-xs font-bold text-[#007f5f] hover:bg-[#e8fff7] hover:border-[#007f5f] transition cursor-pointer"
                          >
                            Open Module
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleItem(mod.id)}
                          aria-label={open ? `Collapse ${mod.title}` : `Expand ${mod.title}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#CFDDE0] bg-white text-[#5B7077] hover:bg-[#F9FBFB] cursor-pointer"
                        >
                          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {open && (
                      <div className="border-t border-[#E5EFF1] bg-[#F9FBFB]/60 px-5 py-4 space-y-4">
                        <div className="grid gap-4 lg:grid-cols-2">
                          {/* Functionalities */}
                          <div className="rounded-xl border border-[#E5EFF1] bg-white p-4 space-y-2.5">
                            <h4 className="text-xs font-black uppercase tracking-wider text-[#1F4E5A]">
                              What This Module Does (Functionalities)
                            </h4>
                            <ul className="space-y-2">
                              {mod.functionalities.map((feat, fIdx) => (
                                <li
                                  key={`${mod.id}-feat-${fIdx}`}
                                  className="flex items-start gap-2 text-xs leading-relaxed text-[#374151]"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#4C9F80]" />
                                  <span>
                                    <HighlightedText text={feat} query={searchQuery} />
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          {/* Step-by-Step How To Use */}
                          <div className="rounded-xl border border-[#E5EFF1] bg-white p-4 space-y-2.5">
                            <h4 className="text-xs font-black uppercase tracking-wider text-[#226048]">
                              How to Use (Step-by-Step Tutorial)
                            </h4>
                            <ol className="space-y-2.5">
                              {mod.howToUseSteps.map((step, sIdx) => (
                                <li
                                  key={`${mod.id}-step-${sIdx}`}
                                  className="flex items-start gap-2.5 text-xs leading-relaxed text-[#374151]"
                                >
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E8F5F1] text-[11px] font-black text-[#226048] border border-[#4C9F80]/30">
                                    {sIdx + 1}
                                  </span>
                                  <span>
                                    <HighlightedText text={step} query={searchQuery} />
                                  </span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>

                        {mod.watchOutFor && (
                          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
                            <Lightbulb className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                            <p className="leading-relaxed">
                              <strong className="font-black">Watch Out / Common Confusion: </strong>
                              <HighlightedText text={mod.watchOutFor} query={searchQuery} />
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </AdminShell>
  );
}

