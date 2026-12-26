import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from "lucide-react";
import { LogoMark } from "./components/LogoMark";
import { DataTable } from "./components/DataTable";
import { ThemedDiagram } from "./components/DiagramFrame";
import { HowItWorksBoard } from "./components/HowItWorksBoard";
import { WorksWithPipeline } from "./components/WorksWithPipeline";
import { DeployTabs } from "./components/DeployTabs";
import { FaqAccordion } from "./components/FaqAccordion";
import { CodeBlock } from "./components/CodeBlock";
import { Reveal } from "./components/Reveal";
import { SearchModal } from "./components/SearchModal";
import { DocsRightToc, DocsView } from "./components/DocsView";
import { ChangelogRightToc, ChangelogView } from "./components/ChangelogView";
import { LATEST_VERSION } from "./data/changelog";
import { useScrollProgress } from "./hooks/useReveal";
import { DOC_GROUPS, DOC_PAGES, getDocPage } from "./data/docs";
import {
  AGENT_SKILL_PROMPT,
  COMPARISON_ROWS,
  CURL_EXAMPLE,
  DOCS_SHORTCUTS,
  ENCRYPTION_MATRIX,
  LANDING_NAV,
  REPO_URL,
  RIGHT_RAIL_SPECS,
  SECURITY_CHECKLIST,
  SECURITY_URL,
} from "./data/content";

type Route =
  | { view: "landing" }
  | { view: "docs"; slug: string; anchor?: string }
  | { view: "changelog"; anchor?: string };

function parseHash(): Route {
  const raw = window.location.hash || "";
  if (raw.startsWith("#/changelog")) {
    const [, anchorPart] = raw.slice("#/changelog".length).split("#");
    return { view: "changelog", anchor: anchorPart || undefined };
  }
  if (raw.startsWith("#/docs")) {
    const rest = raw.slice("#/docs".length);
    const [pathPart, anchorPart] = rest.split("#");
    const slug = pathPart.replace(/^\/+/, "").split("/")[0] || DOC_PAGES[0].slug;
    if (slug === "changelog") {
      return { view: "changelog", anchor: anchorPart || undefined };
    }
    return { view: "docs", slug, anchor: anchorPart || undefined };
  }
  return { view: "landing" };
}

export function App() {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [activeLandingId, setActiveLandingId] = useState("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const progress = useScrollProgress();

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("jself-site-theme", next ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  };

  const navigateHome = useCallback((sectionId?: string) => {
    setMobileMenuOpen(false);
    window.location.hash = sectionId ? `#${sectionId}` : "#/";
    setRoute({ view: "landing" });
    if (sectionId) {
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth" });
      }, 40);
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const navigateChangelog = useCallback((anchor?: string) => {
    setMobileMenuOpen(false);
    window.location.hash = anchor ? `#/changelog#${anchor}` : "#/changelog";
    setRoute({ view: "changelog", anchor });
    if (anchor) {
      window.setTimeout(() => {
        document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const navigateDoc = useCallback(
    (slug: string, anchor?: string) => {
      if (slug === "changelog") {
        navigateChangelog(anchor);
        return;
      }
      setMobileMenuOpen(false);
      window.location.hash = anchor ? `#/docs/${slug}#${anchor}` : `#/docs/${slug}`;
      setRoute({ view: "docs", slug, anchor });
      if (anchor) {
        window.setTimeout(() => {
          document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" });
        }, 60);
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [navigateChangelog],
  );

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for docs search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Scroll-spy for Landing nav (symmetric on scroll down & up)
  useEffect(() => {
    if (route.view !== "landing") return;
    let rafId = 0;

    const updateActiveNav = () => {
      rafId = 0;
      const anchorY = window.innerHeight * 0.35;
      let nextId = LANDING_NAV[0]?.id ?? "overview";

      for (const item of LANDING_NAV) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          nextId = item.id;
          break;
        }
        if (rect.top <= anchorY) {
          nextId = item.id;
        }
      }

      setActiveLandingId((prev) => (prev === nextId ? prev : nextId));
    };

    const onScrollOrResize = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateActiveNav);
      }
    };

    updateActiveNav();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [route.view]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AGENT_SKILL_PROMPT);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const activeDocPage =
    route.view === "docs" ? getDocPage(route.slug) : DOC_PAGES[0];

  return (
    <div
      className="min-h-screen overflow-x-clip transition-colors"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
    >
      {/* Top 2px Emerald Scroll Progress Hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px]"
      >
        <div
          className="h-full origin-left transition-transform duration-75"
          style={{
            backgroundColor: "var(--accent)",
            transform: `scaleX(${progress})`,
          }}
        />
      </div>

      {/* Quick Search Modal (Cmd+K) */}
      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={navigateDoc}
      />

      {/* Mobile / Tablet Sticky Header */}
      <header
        className="sticky top-0 z-40 flex h-14 items-center justify-between border-b px-4 backdrop-blur xl:hidden"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-rail) 92%, transparent)",
          borderColor: "var(--border)",
        }}
      >
        <button
          type="button"
          onClick={() => navigateHome()}
          className="flex items-center gap-2 text-sm font-medium tracking-[-0.01em]"
          style={{ color: "var(--text-primary)" }}
        >
          <LogoMark size={18} />
          <span>Jself-files</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              route.view === "docs"
                ? navigateHome()
                : navigateDoc("cloudflare-setup")
            }
            className="inline-flex h-8 items-center rounded-md border px-2.5 text-xs font-medium"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
          >
            {route.view === "docs" ? "Home" : "Docs"}
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search documentation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-secondary)",
            }}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-secondary)",
            }}
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="sticky top-14 z-30 max-h-[75vh] overflow-y-auto border-b px-4 py-4 xl:hidden"
          style={{
            backgroundColor: "var(--bg-rail)",
            borderColor: "var(--border)",
          }}
        >
          {route.view === "docs" ? (
            <div className="space-y-4">
              {DOC_GROUPS.map((group) => (
                <div key={group} className="space-y-1">
                  <p
                    className="px-2 font-mono text-[10px] uppercase tracking-[0.1em]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {group}
                  </p>
                  {DOC_PAGES.filter((p) => p.group === group).map((page) => {
                    const active = page.slug === activeDocPage.slug;
                    return (
                      <button
                        key={page.slug}
                        type="button"
                        onClick={() => navigateDoc(page.slug)}
                        className="block w-full rounded-md px-2.5 py-2 text-left text-xs transition"
                        style={{
                          backgroundColor: active
                            ? "var(--bg-elevated)"
                            : "transparent",
                          color: active
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                          fontWeight: active ? 500 : 400,
                        }}
                      >
                        {page.title}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {LANDING_NAV.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateHome(item.id)}
                  className="rounded-md px-3 py-2 text-left text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {item.label}
                </button>
              ))}
              {DOCS_SHORTCUTS.map((doc) => (
                <button
                  key={doc.slug}
                  type="button"
                  onClick={() => navigateDoc(doc.slug)}
                  className="rounded-md px-3 py-2 text-left text-xs font-medium"
                  style={{ color: "var(--accent)" }}
                >
                  {doc.label} →
                </button>
              ))}
              <button
                type="button"
                onClick={() => navigateChangelog()}
                className="rounded-md px-3 py-2 text-left text-xs font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                Changelog · v{LATEST_VERSION} →
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3-Column Unified App Shell */}
      <div className="flex min-h-screen w-full">
        {/* Left Navigation Rail */}
        <aside
          className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r xl:flex"
          style={{
            backgroundColor: "var(--bg-rail)",
            borderColor: "var(--border)",
          }}
        >
          {/* Brand */}
          <div className="flex items-center justify-between px-4 pt-5 pb-3">
            <button
              type="button"
              onClick={() => navigateHome()}
              className="flex items-center gap-2 text-sm font-medium tracking-[-0.015em]"
              style={{ color: "var(--text-primary)" }}
            >
              <LogoMark size={18} />
              <span>Jself-files</span>
            </button>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-[11px] transition hover:opacity-80"
              style={{ color: "var(--text-muted)" }}
            >
              GitHub
              <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>

          {/* Mode Switcher (Overview | Docs) */}
          <div className="px-4 pb-3">
            <div
              className="grid grid-cols-2 rounded-lg border p-0.5 text-xs font-medium"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border)",
              }}
            >
              <button
                type="button"
                onClick={() => navigateHome()}
                className="rounded-md py-1.5 transition"
                style={{
                  backgroundColor:
                    route.view === "landing" ? "var(--bg-elevated)" : "transparent",
                  color:
                    route.view === "landing"
                      ? "var(--text-primary)"
                      : "var(--text-muted)",
                }}
              >
                Overview
              </button>
              <button
                type="button"
                onClick={() => navigateDoc(activeDocPage.slug)}
                className="rounded-md py-1.5 transition"
                style={{
                  backgroundColor:
                    route.view === "docs" ? "var(--bg-elevated)" : "transparent",
                  color:
                    route.view === "docs"
                      ? "var(--text-primary)"
                      : "var(--text-muted)",
                }}
              >
                Docs
              </button>
            </div>
          </div>

          {/* Changelog Link */}
          <div className="px-4 pb-3">
            <button
              type="button"
              onClick={() => navigateChangelog()}
              className="flex h-8 w-full items-center justify-between rounded-md border px-2.5 text-xs font-medium transition hover:opacity-90"
              style={{
                backgroundColor:
                  route.view === "changelog"
                    ? "var(--bg-elevated)"
                    : "var(--bg-surface)",
                borderColor:
                  route.view === "changelog"
                    ? "var(--accent)"
                    : "var(--border)",
                color:
                  route.view === "changelog"
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
              }}
            >
              <span>Changelog</span>
              <span
                className="font-mono text-[10.5px] tabular-nums"
                style={{
                  color:
                    route.view === "changelog"
                      ? "var(--accent)"
                      : "var(--text-muted)",
                }}
              >
                v{LATEST_VERSION}
              </span>
            </button>
          </div>

          {/* Search Trigger */}
          <div className="px-4 pb-4">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-8 w-full items-center justify-between rounded-md border px-2.5 text-xs transition hover:opacity-90"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
                color: "var(--text-muted)",
              }}
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                Search docs…
              </span>
              <kbd className="rounded border px-1 py-0.2 font-mono text-[10px]" style={{ borderColor: "var(--border)" }}>
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Dynamic Sidebar Nav */}
          <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Sidebar">
            {route.view === "landing" ? (
              <>
                <ul className="space-y-0.5">
                  {LANDING_NAV.map((item) => {
                    const active = activeLandingId === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigateHome(item.id)}
                          className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[13px] transition"
                          style={{
                            backgroundColor: active
                              ? "var(--bg-elevated)"
                              : "transparent",
                            color: active
                              ? "var(--text-primary)"
                              : "var(--text-secondary)",
                            fontWeight: active ? 500 : 400,
                          }}
                        >
                          {item.label}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <div
                  className="my-4 border-t"
                  style={{ borderColor: "var(--border)" }}
                />

                <p
                  className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.1em]"
                  style={{ color: "var(--text-muted)" }}
                >
                  Setup Docs
                </p>
                <ul className="space-y-0.5">
                  {DOCS_SHORTCUTS.map((doc) => (
                    <li key={doc.slug}>
                      <button
                        type="button"
                        onClick={() => navigateDoc(doc.slug)}
                        className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px] transition hover:opacity-90"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        <span className="truncate">{doc.label}</span>
                        <ArrowRight
                          className="h-3 w-3 shrink-0"
                          style={{ color: "var(--text-muted)" }}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="space-y-5">
                {DOC_GROUPS.map((group) => (
                  <div key={group}>
                    <p
                      className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.1em]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {group}
                    </p>
                    <ul className="space-y-0.5">
                      {DOC_PAGES.filter((p) => p.group === group).map((page) => {
                        const active = page.slug === activeDocPage.slug;
                        return (
                          <li key={page.slug}>
                            <button
                              type="button"
                              onClick={() => navigateDoc(page.slug)}
                              className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[13px] transition"
                              style={{
                                backgroundColor: active
                                  ? "var(--bg-elevated)"
                                  : "transparent",
                                color: active
                                  ? "var(--text-primary)"
                                  : "var(--text-secondary)",
                                fontWeight: active ? 500 : 400,
                              }}
                            >
                              <span className="truncate">{page.title}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </nav>

          {/* Bottom Pinned Footer */}
          <div
            className="flex items-center justify-between border-t px-4 py-3.5"
            style={{ borderColor: "var(--border)" }}
          >
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-xs transition"
              style={{ color: "var(--text-secondary)" }}
            >
              {dark ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark</span>
                </>
              )}
            </button>
            <span
              className="font-mono text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              MIT
            </span>
          </div>
        </aside>

        {/* Center Main Canvas */}
        <main className="min-w-0 flex-1">
          {route.view === "changelog" ? (
            <ChangelogView />
          ) : route.view === "docs" ? (
            <DocsView page={activeDocPage} onNavigate={navigateDoc} />
          ) : (
            <>
              {/* 1. Hero Section */}
              <section
                id="overview"
                className="border-b px-5 pt-16 pb-16 sm:px-8 sm:pt-20 sm:pb-20"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-4xl">
                  <div className="mx-auto max-w-2xl text-center">
                    <h1
                      className="text-4xl font-semibold leading-[1.08] tracking-[-0.035em] sm:text-5xl md:text-[56px]"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Personal file hosting for{" "}
                      <span
                        className="inline-block rounded-md px-2.5 py-0.5"
                        style={{
                          backgroundColor: "var(--pill-bg)",
                          color: "var(--text-primary)",
                        }}
                      >
                        humans
                      </span>{" "}
                      and{" "}
                      <span
                        className="inline-block rounded-md px-2.5 py-0.5"
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-fg)",
                        }}
                      >
                        agents
                      </span>
                      .
                    </h1>

                    <p
                      className="mx-auto mt-5 max-w-lg text-sm leading-relaxed sm:text-[15px]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Temporary or permanent links with instant client-side SHA-256
                      deduplication and Zero-Knowledge E2EE. Deploy for $0/month on
                      Cloudflare Workers or self-host in Docker.
                    </p>

                    <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                      <button
                        type="button"
                        onClick={() => navigateDoc("cloudflare-setup")}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-sm font-medium transition hover:opacity-90"
                        style={{
                          backgroundColor: "var(--cta-bg)",
                          color: "var(--cta-fg)",
                        }}
                      >
                        Setup Docs
                        <ArrowRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateHome("deploy")}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-md border px-5 text-sm font-medium transition hover:opacity-85"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-strong)",
                          color: "var(--text-primary)",
                        }}
                      >
                        Quickstart
                      </button>
                    </div>
                  </div>
                </div>

                {/* Unframed Larger Architecture Flow SVG */}
                <Reveal delayMs={100} className="mx-auto mt-12 max-w-6xl sm:mt-16">
                  <ThemedDiagram id="architecture-flow" />
                </Reveal>
              </section>

              {/* 2. Ecosystem & 1-Prompt Agent Strip */}
              <section
                className="border-b px-5 py-10 sm:px-8"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-4xl space-y-6">
                  <div className="space-y-4">
                    <span
                      className="block font-mono text-[11px] uppercase tracking-[0.08em]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Works with
                    </span>
                    <WorksWithPipeline />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                      Automatic Setup (Recommended) —{" "}
                      <span style={{ color: "var(--text-secondary)", fontWeight: 400 }}>
                        Let your AI agent handle everything automatically. No manual setup required.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigateDoc("cloudflare-setup")}
                      className="text-[11px] font-medium transition hover:opacity-80"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Or follow manual setup →
                    </button>
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border)",
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <code
                        className="block truncate text-xs"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {AGENT_SKILL_PROMPT}
                      </code>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copyPrompt()}
                        className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-strong)",
                          color: copiedPrompt
                            ? "var(--accent)"
                            : "var(--text-primary)",
                        }}
                      >
                        {copiedPrompt ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy prompt
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateDoc("ai-agent-setup")}
                        className="hidden items-center gap-1 text-xs font-medium sm:inline-flex"
                        style={{ color: "var(--accent)" }}
                      >
                        Guide
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* 3. Architectural Isometric Triptych */}
              <section
                id="how-it-works"
                className="border-b px-4 py-14 sm:px-8 sm:py-20"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-6xl">
                  <Reveal className="mb-10 max-w-xl space-y-2">
                    <p
                      className="font-mono text-[11px] uppercase tracking-[0.1em]"
                      style={{ color: "var(--accent)" }}
                    >
                      How it works
                    </p>
                    <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                      Engineered for privacy and zero surprise bills.
                    </h2>
                  </Reveal>
                  <HowItWorksBoard />
                </div>
              </section>

              {/* 4. Seamless 1px Hairline Bento Grid */}
              <section
                id="capabilities"
                className="border-b px-5 py-16 sm:px-8 sm:py-24"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-4xl">
                  <Reveal className="mb-10 max-w-xl space-y-2">
                    <p
                      className="font-mono text-[11px] uppercase tracking-[0.1em]"
                      style={{ color: "var(--accent)" }}
                    >
                      Capabilities
                    </p>
                    <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                      Everything required for personal file infrastructure.
                    </h2>
                  </Reveal>

                  {/* Unframed Showcase 1: One codebase, two runtimes */}
                  <Reveal>
                    <div className="mb-16 grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
                      <div className="space-y-4 lg:col-span-5">
                        <p
                          className="font-mono text-[11px] font-semibold"
                          style={{ color: "var(--accent)" }}
                        >
                          04
                        </p>
                        <h3 className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
                          One codebase, two runtimes
                        </h3>
                        <p
                          className="text-sm leading-relaxed"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          The same TypeScript source deploys to Cloudflare Workers for $0/month, or runs in your own Docker container on Node.js 22 with SQLite and Local Disk or S3-compatible storage.
                        </p>
                        <div
                          className="divide-y rounded-lg border text-xs"
                          style={{
                            backgroundColor: "var(--bg-surface)",
                            borderColor: "var(--border)",
                          }}
                        >
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                            <span className="font-medium">Cloudflare</span>
                            <span className="font-mono text-[11px]" style={{ color: "var(--accent)" }}>
                              Workers · D1 · R2 ($0/mo)
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5" style={{ borderColor: "var(--border)" }}>
                            <span className="font-medium">Docker</span>
                            <span className="font-mono text-[11px]" style={{ color: "var(--text-secondary)" }}>
                              Node 22 · SQLite · S3
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateDoc("docker-setup")}
                          className="inline-flex w-fit items-center gap-1 text-xs font-medium transition hover:opacity-80"
                          style={{ color: "var(--accent)" }}
                        >
                          Docker self-host guide
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="lg:col-span-7">
                        <ThemedDiagram
                          id="one-codebase-two-runtimes"
                          className="mx-auto max-w-[480px]"
                        />
                      </div>
                    </div>
                  </Reveal>

                  {/* Unframed Showcase 2: Hardened by default */}
                  <Reveal>
                    <div className="mb-16 grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
                      <div className="order-2 lg:order-1 lg:col-span-7">
                        <ThemedDiagram
                          id="hardened-by-default"
                          className="mx-auto max-w-[480px]"
                        />
                      </div>
                      <div className="order-1 space-y-4 lg:order-2 lg:col-span-5">
                        <p
                          className="font-mono text-[11px] font-semibold"
                          style={{ color: "var(--accent)" }}
                        >
                          05
                        </p>
                        <h3 className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
                          Hardened by default
                        </h3>
                        <p
                          className="text-sm leading-relaxed"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          Rate limits, CSRF checks, an XSS sandbox, and explicit 404s for dotfiles are enabled from the start so risky requests stop before your files.
                        </p>
                        <ul
                          className="divide-y rounded-lg border text-xs"
                          style={{
                            backgroundColor: "var(--bg-surface)",
                            borderColor: "var(--border)",
                          }}
                        >
                          {SECURITY_CHECKLIST.map((item) => (
                            <li
                              key={item.label}
                              className="flex items-center justify-between gap-2 px-3.5 py-2"
                              style={{ borderColor: "var(--border)" }}
                            >
                              <span className="font-medium">{item.label}</span>
                              <span
                                className="font-mono text-[10.5px]"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {item.detail}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          onClick={() => navigateDoc("security-e2ee")}
                          className="inline-flex w-fit items-center gap-1 text-xs font-medium transition hover:opacity-80"
                          style={{ color: "var(--accent)" }}
                        >
                          Security & E2EE docs
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </Reveal>

                  <Reveal>
                    <div
                      className="hairline-grid grid grid-cols-1 overflow-hidden rounded-xl border lg:grid-cols-12"
                      style={{ borderColor: "var(--border)" }}
                    >
                      {/* Tile 1: CLI & ShareX */}
                      <div
                        className="flex min-w-0 flex-col justify-between gap-4 p-4 sm:p-6 lg:col-span-6"
                        style={{ backgroundColor: "var(--bg-surface)" }}
                      >
                        <div className="space-y-1.5">
                          <h3 className="text-sm font-semibold">
                            Terminal & ShareX API
                          </h3>
                          <p
                            className="text-xs leading-relaxed"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            Upload via <code className="font-mono">POST /api/v1/upload</code>{" "}
                            using scoped <code className="font-mono">jself_</code> keys or
                            export a ready-to-import <code className="font-mono">.sxcu</code> profile.
                          </p>
                        </div>
                        <CodeBlock label="POST /api/v1/upload" code={CURL_EXAMPLE} />
                        <button
                          type="button"
                          onClick={() => navigateDoc("api-cli")}
                          className="inline-flex w-fit items-center gap-1 text-xs font-medium transition hover:opacity-80"
                          style={{ color: "var(--accent)" }}
                        >
                          API & ShareX docs
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>

                      {/* Tile 2: Built-in Viewer & Encryption Modes Matrix */}
                      <div
                        className="flex min-w-0 flex-col justify-between gap-4 p-4 sm:p-6 lg:col-span-6"
                        style={{ backgroundColor: "var(--bg-surface)" }}
                      >
                        <div className="space-y-1.5">
                          <h3 className="text-sm font-semibold">
                            Built-in viewer &amp; three encryption modes
                          </h3>
                          <p
                            className="text-xs leading-relaxed"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            Scroll-to-zoom image lightbox with drag/pan, client-side Office previews (.docx, .xlsx, .pptx, .csv), inline PDF, XSS-safe Markdown, line-numbered code with Ctrl+Scroll zoom, and in-browser E2EE decryption.
                          </p>
                        </div>
                        <DataTable
                          headers={["Mode", "Dedup", "Server View"]}
                          rows={ENCRYPTION_MATRIX.map((r) => [
                            r.mode,
                            r.dedup,
                            r.visibility,
                          ])}
                          compact
                          minWidth={340}
                        />
                      </div>
                    </div>
                  </Reveal>
                </div>
              </section>

              {/* 5. Comparison Table */}
              <section
                id="compare"
                className="border-b px-5 py-16 sm:px-8 sm:py-24"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-4xl">
                  <Reveal className="mb-8 space-y-2">
                    <p
                      className="font-mono text-[11px] uppercase tracking-[0.1em]"
                      style={{ color: "var(--accent)" }}
                    >
                      Comparison
                    </p>
                    <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                      Built for ownership, not ad-supported limits.
                    </h2>
                  </Reveal>

                  <Reveal>
                    <DataTable
                      headers={[
                        "Feature",
                        "Jself-files",
                        "tmpfiles.org",
                        "onlyfiles",
                        "Gokapi",
                      ]}
                      rows={COMPARISON_ROWS.map((row) => [
                        row.feature,
                        row.jself,
                        row.tmpfiles,
                        row.onlyfiles,
                        row.gokapi,
                      ])}
                      highlightColIndex={1}
                      stickyFirstCol
                      minWidth={620}
                    />
                  </Reveal>
                </div>
              </section>

              {/* 6. Quickstart */}
              <section
                id="deploy"
                className="border-b px-5 py-16 sm:px-8 sm:py-24"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-4xl">
                  <Reveal className="mb-8 space-y-2">
                    <p
                      className="font-mono text-[11px] uppercase tracking-[0.1em]"
                      style={{ color: "var(--accent)" }}
                    >
                      Quickstart
                    </p>
                    <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                      Deploy in minutes.
                    </h2>
                  </Reveal>

                  <Reveal>
                    <DeployTabs />
                    <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                      <button
                        type="button"
                        onClick={() => navigateDoc("cloudflare-setup")}
                        className="inline-flex items-center gap-1 font-medium transition hover:opacity-80"
                        style={{ color: "var(--accent)" }}
                      >
                        Full Cloudflare guide
                        <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateDoc("docker-setup")}
                        className="inline-flex items-center gap-1 font-medium transition hover:opacity-80"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Full Docker guide
                        <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateDoc("ai-agent-setup")}
                        className="inline-flex items-center gap-1 font-medium transition hover:opacity-80"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        AI Agent setup guide
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </Reveal>
                </div>
              </section>

              {/* 7. FAQ */}
              <section
                id="faq"
                className="border-b px-5 py-16 sm:px-8 sm:py-24"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="mx-auto max-w-4xl">
                  <Reveal>
                    <h2 className="mb-6 text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                      Questions
                    </h2>
                    <FaqAccordion />
                  </Reveal>
                </div>
              </section>

              {/* 8. Final CTA Banner */}
              <section
                className="relative overflow-hidden border-b px-5 py-16 sm:px-8 sm:py-20"
                style={{ borderColor: "var(--border)" }}
              >
                <div
                  className="stipple-emerald pointer-events-none absolute inset-0"
                  aria-hidden="true"
                />
                <div className="relative z-10 mx-auto max-w-4xl">
                  <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                    Own your file links.
                  </h2>
                  <p
                    className="mt-2 max-w-md text-sm"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    $0/month on Cloudflare R2 Free Tier (protected by a hard 9.0 GB
                    Quota Guard), or self-host in Docker. Full source under the MIT
                    License.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigateDoc("cloudflare-setup")}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-xs font-medium transition hover:opacity-90"
                      style={{
                        backgroundColor: "var(--cta-bg)",
                        color: "var(--cta-fg)",
                      }}
                    >
                      Read Setup Docs
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={REPO_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border px-4 text-xs font-medium transition hover:opacity-85"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-strong)",
                        color: "var(--text-primary)",
                      }}
                    >
                      View on GitHub
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </section>

              {/* Footer */}
              <footer className="px-5 py-12 sm:px-8">
                <div className="mx-auto max-w-4xl">
                  <div className="grid grid-cols-2 gap-8 text-xs sm:grid-cols-4">
                    <div className="space-y-2.5">
                      <p className="font-medium">Product</p>
                      <ul className="space-y-2" style={{ color: "var(--text-secondary)" }}>
                        <li><button type="button" onClick={() => navigateHome("overview")}>Overview</button></li>
                        <li><button type="button" onClick={() => navigateHome("how-it-works")}>How it works</button></li>
                        <li><button type="button" onClick={() => navigateHome("capabilities")}>Capabilities</button></li>
                        <li><button type="button" onClick={() => navigateHome("compare")}>Compare</button></li>
                      </ul>
                    </div>
                    <div className="space-y-2.5">
                      <p className="font-medium">Documentation</p>
                      <ul className="space-y-2" style={{ color: "var(--text-secondary)" }}>
                        <li><button type="button" onClick={() => navigateDoc("introduction")}>Introduction</button></li>
                        <li><button type="button" onClick={() => navigateDoc("cloudflare-setup")}>Cloudflare $0/mo</button></li>
                        <li><button type="button" onClick={() => navigateDoc("docker-setup")}>Docker Self-Host</button></li>
                        <li><button type="button" onClick={() => navigateDoc("api-cli")}>CLI & ShareX API</button></li>
                      </ul>
                    </div>
                    <div className="space-y-2.5">
                      <p className="font-medium">Security</p>
                      <ul className="space-y-2" style={{ color: "var(--text-secondary)" }}>
                        <li><button type="button" onClick={() => navigateDoc("security-e2ee")}>Security & E2EE</button></li>
                        <li><a href={SECURITY_URL} target="_blank" rel="noreferrer">SECURITY.md</a></li>
                        <li><a href={`${REPO_URL}/security/advisories/new`} target="_blank" rel="noreferrer">Report Vulnerability</a></li>
                      </ul>
                    </div>
                    <div className="space-y-2.5">
                      <p className="font-medium">Project</p>
                      <ul className="space-y-2" style={{ color: "var(--text-secondary)" }}>
                        <li><button type="button" onClick={() => navigateChangelog()}>Changelog</button></li>
                        <li><a href={REPO_URL} target="_blank" rel="noreferrer">GitHub Repo</a></li>
                        <li><a href="./llms.txt" target="_blank" rel="noreferrer">llms.txt</a></li>
                        <li><a href="./llms-full.txt" target="_blank" rel="noreferrer">llms-full.txt</a></li>
                        <li><a href={`${REPO_URL}/blob/main/CONTRIBUTING.md`} target="_blank" rel="noreferrer">Contributing</a></li>
                        <li><a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer">MIT License</a></li>
                      </ul>
                    </div>
                  </div>

                  <div
                    className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-xs"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--text-muted)",
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <LogoMark size={15} />
                      <span>Jself-files</span>
                    </div>
                    <span>MIT License · Open Source</span>
                  </div>
                </div>
              </footer>
            </>
          )}
        </main>

        {/* Right Context Rail */}
        <aside
          className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-l px-5 py-6 xl:flex"
          style={{
            backgroundColor: "var(--bg-rail)",
            borderColor: "var(--border)",
          }}
        >
          {route.view === "changelog" ? (
            <ChangelogRightToc />
          ) : route.view === "docs" ? (
            <DocsRightToc page={activeDocPage} />
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigateDoc("cloudflare-setup")}
                className="group rounded-lg border p-3.5 text-left transition"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                }}
              >
                <p className="text-xs font-medium">Full Setup Docs</p>
                <p
                  className="mt-1 inline-flex items-center gap-1 text-[11px]"
                  style={{ color: "var(--accent)" }}
                >
                  Cloudflare & Docker
                  <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                </p>
              </button>

              <div
                className="my-5 border-t"
                style={{ borderColor: "var(--border)" }}
              />

              <div className="space-y-4">
                {RIGHT_RAIL_SPECS.map((spec) => (
                  <div key={spec.label} className="space-y-0.5">
                    <p
                      className="text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {spec.label}
                    </p>
                    <p className="font-mono text-sm font-medium tabular-nums">
                      {spec.value}
                    </p>
                  </div>
                ))}
              </div>

              <div
                className="my-5 border-t"
                style={{ borderColor: "var(--border)" }}
              />

              <button
                type="button"
                onClick={() => navigateChangelog()}
                className="flex items-center gap-2 text-left text-xs transition hover:opacity-80"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: "var(--accent)" }}
                />
                <span style={{ color: "var(--text-secondary)" }}>
                  Private by default · v{LATEST_VERSION}
                </span>
              </button>

              <div className="mt-auto pt-6">
                <button
                  type="button"
                  onClick={() => navigateDoc("introduction")}
                  className="inline-flex items-center gap-1 text-xs transition hover:opacity-80"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Open Docs
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
