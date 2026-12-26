import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Search, X } from "lucide-react";
import { CHANGELOG_RELEASES } from "../data/changelog";
import { REPO_URL } from "../data/content";
import { changelogToMarkdown } from "../lib/markdownExport";
import { PageActionsMenu } from "./PageActionsMenu";
import { SelectMenu } from "./SelectMenu";

function renderRichText(text: string): ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong
          key={idx}
          className="font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {renderRichText(token.slice(2, -2))}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded px-1 py-0.5 font-mono text-[12px]"
          style={{
            backgroundColor: "var(--bg-elevated)",
            color: "var(--text-primary)",
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{token}</span>;
  });
}

export function ChangelogView() {
  const [query, setQuery] = useState("");
  const [activeVersion, setActiveVersion] = useState(
    CHANGELOG_RELEASES[0]?.version ?? "0.1.0",
  );
  const scrollLockUntilRef = useRef(0);

  const pageMarkdown = useMemo(
    () => changelogToMarkdown(CHANGELOG_RELEASES),
    [],
  );

  const filteredReleases = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CHANGELOG_RELEASES;
    return CHANGELOG_RELEASES.filter(
      (rel) =>
        rel.version.toLowerCase().includes(q) ||
        rel.title.toLowerCase().includes(q) ||
        rel.summary.toLowerCase().includes(q) ||
        rel.displayDate.toLowerCase().includes(q) ||
        (rel.migration ?? "").toLowerCase().includes(q) ||
        rel.keywords.some((kw) => kw.toLowerCase().includes(q)),
    );
  }, [query]);

  const versionOptions = useMemo(
    () =>
      filteredReleases.map((rel) => ({
        value: rel.version,
        label: `v${rel.version}`,
        meta: rel.date.slice(5),
      })),
    [filteredReleases],
  );

  useEffect(() => {
    if (
      filteredReleases.length > 0 &&
      !filteredReleases.some((r) => r.version === activeVersion)
    ) {
      setActiveVersion(filteredReleases[0].version);
    }
  }, [filteredReleases, activeVersion]);

  useEffect(() => {
    if (filteredReleases.length === 0) return;
    let rafId = 0;

    const updateActive = () => {
      rafId = 0;
      if (performance.now() < scrollLockUntilRef.current) return;
      const anchorY = window.innerHeight * 0.3;
      let nextVersion = filteredReleases[0].version;

      for (const rel of filteredReleases) {
        const el = document.getElementById(rel.slug);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          nextVersion = rel.version;
          break;
        }
        if (rect.top <= anchorY) {
          nextVersion = rel.version;
        }
      }

      setActiveVersion((prev) => (prev === nextVersion ? prev : nextVersion));
    };

    const onScrollOrResize = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateActive);
      }
    };

    updateActive();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [filteredReleases]);

  const handleSelectVersion = (ver: string) => {
    setActiveVersion(ver);
    scrollLockUntilRef.current = performance.now() + 650;
    const target = CHANGELOG_RELEASES.find((r) => r.version === ver);
    if (target) {
      document.getElementById(target.slug)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  return (
    <article className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-12">
      {/* Header */}
      <header className="space-y-2.5">
        <p className="text-xs font-medium" style={{ color: "var(--accent)" }}>
          Releases
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
            Changelog
          </h1>
          <PageActionsMenu
            title="Changelog"
            markdown={pageMarkdown}
            markdownUrl="./changelog.md"
            githubUrl={`${REPO_URL}/blob/main/CHANGELOG.md`}
          />
        </div>

        <p
          className="text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          Notable non-UI updates, security fixes, and migrations for Jself-files.
        </p>
      </header>

      {/* Search + Custom Version Combobox Row */}
      <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search changelog"
            aria-label="Search changelog"
            className="h-10 w-full rounded-lg border px-3.5 pr-16 text-sm outline-none transition-colors focus:border-[var(--border-strong)]"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
              color: "var(--text-primary)",
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-8 top-1/2 -translate-y-1/2 rounded p-1 transition hover:opacity-75"
              style={{ color: "var(--text-muted)" }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <Search
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: "var(--text-muted)" }}
          />
        </div>

        <SelectMenu
          value={activeVersion}
          options={
            versionOptions.length > 0
              ? versionOptions
              : [{ value: activeVersion, label: `v${activeVersion}` }]
          }
          onChange={handleSelectVersion}
          ariaLabel="Jump to version"
          className="sm:w-44"
        />
      </div>

      {/* Vertical Timeline */}
      <div className="mt-10">
        {filteredReleases.length === 0 ? (
          <p
            className="py-12 text-center text-sm"
            style={{ color: "var(--text-muted)" }}
          >
            No releases match &ldquo;{query}&rdquo;.
          </p>
        ) : (
          filteredReleases.map((release, idx) => {
            const isLast = idx === filteredReleases.length - 1;
            const isActive = release.version === activeVersion;
            return (
              <section
                key={release.slug}
                id={release.slug}
                className="grid scroll-mt-20 grid-cols-1 gap-2 md:grid-cols-12 md:gap-8"
              >
                {/* Left quiet sticky timeline rail */}
                <div className="relative pb-1 md:col-span-3 md:pb-14">
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className="hidden md:block md:absolute md:left-[3px] md:top-3 md:bottom-0 md:w-px"
                      style={{ backgroundColor: "var(--border)" }}
                    />
                  )}
                  <div className="flex items-center gap-3 md:sticky md:top-20 md:self-start">
                    <span
                      aria-hidden="true"
                      className="h-[7px] w-[7px] shrink-0 rounded-full transition-colors"
                      style={{
                        backgroundColor: isActive
                          ? "var(--text-primary)"
                          : "var(--text-muted)",
                      }}
                    />
                    <span
                      className="font-mono text-xs leading-6 transition-colors sm:text-[13px]"
                      style={{
                        color: isActive
                          ? "var(--text-primary)"
                          : "var(--text-secondary)",
                        fontWeight: isActive ? 500 : 400,
                      }}
                    >
                      v{release.version}
                    </span>
                  </div>
                </div>

                {/* Right concise release entry */}
                <div className="space-y-3 pb-14 md:col-span-9">
                  <h2
                    className="text-[15px] font-semibold tracking-[-0.01em]"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {release.displayDate}
                  </h2>

                  <p
                    className="text-sm leading-7"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {renderRichText(release.summary)}
                  </p>

                  {release.migration &&
                    release.migration.toLowerCase() !== "none" && (
                      <p
                        className="font-mono text-[11.5px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Migration: {release.migration}
                      </p>
                    )}

                  <div className="pt-1">
                    <a
                      href={`${REPO_URL}/blob/main/CHANGELOG.md#${release.githubAnchor}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 border-b pb-0.5 text-sm font-medium transition hover:opacity-75"
                      style={{
                        borderColor: "var(--border-strong)",
                        color: "var(--text-primary)",
                      }}
                    >
                      <span>All changes in {release.version}</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5"
                        style={{ color: "var(--text-muted)" }}
                      />
                    </a>
                  </div>
                </div>
              </section>
            );
          })
        )}
      </div>
    </article>
  );
}

export function ChangelogRightToc() {
  const [activeSlug, setActiveSlug] = useState(
    CHANGELOG_RELEASES[0]?.slug ?? "",
  );

  useEffect(() => {
    let rafId = 0;

    const updateActive = () => {
      rafId = 0;
      const anchorY = window.innerHeight * 0.35;
      let nextSlug = CHANGELOG_RELEASES[0]?.slug ?? "";

      for (const rel of CHANGELOG_RELEASES) {
        const el = document.getElementById(rel.slug);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          nextSlug = rel.slug;
          break;
        }
        if (rect.top <= anchorY) {
          nextSlug = rel.slug;
        }
      }

      setActiveSlug((prev) => (prev === nextSlug ? prev : nextSlug));
    };

    const onScrollOrResize = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateActive);
      }
    };

    updateActive();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      <p
        className="font-mono text-[10px] uppercase tracking-[0.1em]"
        style={{ color: "var(--text-muted)" }}
      >
        Releases
      </p>
      <ul
        className="mt-3 space-y-1 border-l"
        style={{ borderColor: "var(--border)" }}
      >
        {CHANGELOG_RELEASES.map((rel) => {
          const active = rel.slug === activeSlug;
          return (
            <li key={rel.slug}>
              <a
                href={`#/changelog#${rel.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  document
                    .getElementById(rel.slug)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="-ml-px flex items-center justify-between gap-2 border-l-2 py-1 pl-3 font-mono text-xs transition"
                style={{
                  borderColor: active ? "var(--text-primary)" : "transparent",
                  color: active ? "var(--text-primary)" : "var(--text-secondary)",
                  fontWeight: active ? 500 : 400,
                }}
              >
                <span>v{rel.version}</span>
                <span
                  className="text-[10.5px] tabular-nums"
                  style={{ color: "var(--text-muted)" }}
                >
                  {rel.date.slice(5)}
                </span>
              </a>
            </li>
          );
        })}
      </ul>

      <div
        className="mt-auto space-y-2 border-t pt-5 text-xs"
        style={{ borderColor: "var(--border)" }}
      >
        <a
          href={`${REPO_URL}/blob/main/CHANGELOG.md`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between transition hover:opacity-80"
          style={{ color: "var(--text-secondary)" }}
        >
          <span>CHANGELOG.md</span>
          <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
        </a>
        <a
          href="./llms.txt"
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between transition hover:opacity-80"
          style={{ color: "var(--text-secondary)" }}
        >
          <span>llms.txt</span>
          <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
        </a>
      </div>
    </div>
  );
}
