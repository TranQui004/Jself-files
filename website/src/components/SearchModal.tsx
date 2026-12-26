import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, FileText, Search, X } from "lucide-react";
import { DOC_PAGES } from "../data/docs";
import { CHANGELOG_RELEASES } from "../data/changelog";

interface SearchResult {
  slug: string;
  anchor?: string;
  title: string;
  subtitle: string;
  group: string;
}

export function SearchModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (slug: string, anchor?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const index = useMemo<SearchResult[]>(() => {
    const rows: SearchResult[] = [];
    for (const page of DOC_PAGES) {
      rows.push({
        slug: page.slug,
        title: page.title,
        subtitle: page.description,
        group: page.group,
      });
      for (const section of page.sections) {
        rows.push({
          slug: page.slug,
          anchor: section.id,
          title: section.title,
          subtitle: page.title,
          group: page.group,
        });
      }
    }
    rows.push({
      slug: "changelog",
      title: "Changelog",
      subtitle: "Notable non-UI updates, migrations, security & ops changes",
      group: "Releases",
    });
    for (const rel of CHANGELOG_RELEASES) {
      rows.push({
        slug: "changelog",
        anchor: rel.slug,
        title: `v${rel.version} — ${rel.title}`,
        subtitle: `${rel.date} · ${rel.summary}`,
        group: "Changelog",
      });
    }
    return rows;
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return index.filter((r) => !r.anchor);
    return index
      .filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.subtitle.toLowerCase().includes(q) ||
          r.group.toLowerCase().includes(q),
      )
      .slice(0, 10);
  }, [index, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-20 sm:pt-28"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.55)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Search documentation"
      >
        <div
          className="flex items-center gap-2.5 border-b px-4 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search docs (e.g. cloudflare, docker, e2ee, curl)..."
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded p-1 transition hover:opacity-75"
            style={{ color: "var(--text-muted)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {results.length === 0 ? (
            <p
              className="px-3 py-6 text-center text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              No matching documentation pages for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            results.map((item) => (
              <button
                key={`${item.slug}-${item.anchor ?? "root"}`}
                type="button"
                onClick={() => {
                  onNavigate(item.slug, item.anchor);
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition"
                style={{ color: "var(--text-primary)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--bg-elevated)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "transparent";
                }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileText
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: item.anchor ? "var(--text-muted)" : "var(--accent)" }}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{item.title}</p>
                    <p
                      className="truncate text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {item.group} · {item.subtitle}
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: "var(--text-muted)" }}
                />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
