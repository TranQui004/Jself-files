import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Info,
  Lightbulb,
} from "lucide-react";
import { DOC_PAGES, type DocPage } from "../data/docs";
import { REPO_URL, SECURITY_URL } from "../data/content";
import { docPageToMarkdown } from "../lib/markdownExport";
import { CodeBlock } from "./CodeBlock";
import { DataTable } from "./DataTable";
import { ThemedDiagram } from "./DiagramFrame";
import { PageActionsMenu } from "./PageActionsMenu";

export function DocsView({
  page,
  onNavigate,
}: {
  page: DocPage;
  onNavigate: (slug: string, anchor?: string) => void;
}) {
  const pageMarkdown = useMemo(() => docPageToMarkdown(page), [page]);
  const githubPageUrl = `${REPO_URL}/blob/main/${page.sourcePath}`;

  const index = DOC_PAGES.findIndex((p) => p.slug === page.slug);
  const prev = index > 0 ? DOC_PAGES[index - 1] : null;
  const next = index < DOC_PAGES.length - 1 ? DOC_PAGES[index + 1] : null;

  return (
    <article className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-12">
      {/* Header */}
      <header
        className="space-y-2.5 border-b pb-8"
        style={{ borderColor: "var(--border)" }}
      >
        <p className="text-xs font-medium" style={{ color: "var(--accent)" }}>
          {page.group}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
            {page.title}
          </h1>
          <PageActionsMenu
            title={page.title}
            markdown={pageMarkdown}
            markdownUrl={`./docs/${page.slug}.md`}
            githubUrl={githubPageUrl}
          />
        </div>

        <p
          className="text-sm leading-relaxed sm:text-[15px]"
          style={{ color: "var(--text-secondary)" }}
        >
          {page.description}
        </p>

        <div
          className="flex flex-wrap items-center gap-4 pt-1 font-mono text-[11px]"
          style={{ color: "var(--text-muted)" }}
        >
          <span>{page.readTime}</span>
          <span>Source: {page.sourcePath}</span>
        </div>
      </header>

      {/* Sections */}
      <div className="space-y-10 py-10">
        {page.sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="scroll-mt-20 space-y-4"
          >
            <h2 className="text-xl font-semibold tracking-[-0.02em]">
              <a
                href={`#/docs/${page.slug}#${section.id}`}
                className="transition hover:opacity-80"
              >
                {section.title}
              </a>
            </h2>

            {section.blocks.map((block, bIdx) => {
              if (block.type === "paragraph") {
                return (
                  <p
                    key={bIdx}
                    className="text-sm leading-7"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {block.text}
                  </p>
                );
              }
              if (block.type === "code") {
                return (
                  <CodeBlock key={bIdx} label={block.label} code={block.code} />
                );
              }
              if (block.type === "callout") {
                const Icon =
                  block.tone === "warning"
                    ? AlertTriangle
                    : block.tone === "tip"
                      ? Lightbulb
                      : Info;
                return (
                  <div
                    key={bIdx}
                    className="rounded-lg border px-4 py-3.5"
                    style={{
                      backgroundColor: "var(--bg-rail)",
                      borderColor: "var(--border)",
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <Icon
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{
                          color:
                            block.tone === "warning"
                              ? "var(--text-primary)"
                              : "var(--text-muted)",
                        }}
                      />
                      <div className="space-y-1">
                        <p className="text-xs font-semibold">{block.title}</p>
                        <p
                          className="text-xs leading-relaxed"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {block.text}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              }
              if (block.type === "list") {
                return (
                  <ul
                    key={bIdx}
                    className="space-y-2 pl-1 text-sm leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {block.items.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <span
                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: "var(--text-muted)" }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                );
              }
              if (block.type === "table") {
                return (
                  <DataTable
                    key={bIdx}
                    headers={block.headers}
                    rows={block.rows}
                    codeFirstCol
                    minWidth={460}
                  />
                );
              }
              if (block.type === "diagram") {
                return (
                  <ThemedDiagram
                    key={bIdx}
                    id={block.name}
                    caption={block.caption}
                    className="my-6"
                  />
                );
              }
              return null;
            })}
          </section>
        ))}
      </div>

      {/* Footer Nav */}
      <div
        className="space-y-6 border-t pt-8"
        style={{ borderColor: "var(--border)" }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {prev ? (
            <button
              type="button"
              onClick={() => onNavigate(prev.slug)}
              className="group rounded-lg border p-4 text-left transition hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
              }}
            >
              <span
                className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em]"
                style={{ color: "var(--text-muted)" }}
              >
                <ArrowLeft className="h-3 w-3" />
                Previous
              </span>
              <p className="mt-1 text-sm font-medium">{prev.title}</p>
            </button>
          ) : (
            <div />
          )}

          {next && (
            <button
              type="button"
              onClick={() => onNavigate(next.slug)}
              className="group rounded-lg border p-4 text-right transition hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
              }}
            >
              <span
                className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em]"
                style={{ color: "var(--text-muted)" }}
              >
                Next
                <ArrowRight className="h-3 w-3" />
              </span>
              <p className="mt-1 text-sm font-medium">{next.title}</p>
            </button>
          )}
        </div>

        <a
          href={githubPageUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs transition hover:opacity-80"
          style={{ color: "var(--text-muted)" }}
        >
          View source on GitHub ({page.sourcePath})
          <ArrowUpRight className="h-3 w-3" />
        </a>
      </div>
    </article>
  );
}

export function DocsRightToc({ page }: { page: DocPage }) {
  const [activeSection, setActiveSection] = useState(
    page.sections[0]?.id ?? "",
  );

  useEffect(() => {
    setActiveSection(page.sections[0]?.id ?? "");
    let rafId = 0;

    const updateActive = () => {
      rafId = 0;
      const anchorY = window.innerHeight * 0.35;
      let nextId = page.sections[0]?.id ?? "";

      for (const section of page.sections) {
        const el = document.getElementById(section.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          nextId = section.id;
          break;
        }
        if (rect.top <= anchorY) {
          nextId = section.id;
        }
      }

      setActiveSection((prev) => (prev === nextId ? prev : nextId));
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
  }, [page]);

  return (
    <div className="flex h-full flex-col">
      <p
        className="font-mono text-[10px] uppercase tracking-[0.1em]"
        style={{ color: "var(--text-muted)" }}
      >
        On this page
      </p>

      <ul
        className="mt-3 space-y-1 border-l"
        style={{ borderColor: "var(--border)" }}
      >
        {page.sections.map((section) => {
          const active = activeSection === section.id;
          return (
            <li key={section.id}>
              <a
                href={`#/docs/${page.slug}#${section.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document
                    .getElementById(section.id)
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
                className="-ml-px block border-l-2 py-1 pl-3 text-xs transition"
                style={{
                  borderColor: active ? "var(--text-primary)" : "transparent",
                  color: active
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
                  fontWeight: active ? 500 : 400,
                }}
              >
                {section.title}
              </a>
            </li>
          );
        })}
      </ul>

      <div
        className="my-6 border-t"
        style={{ borderColor: "var(--border)" }}
      />

      <div className="space-y-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
        <a
          href={SECURITY_URL}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between transition hover:opacity-80"
        >
          <span>SECURITY.md</span>
          <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
        </a>
        <a
          href={`${REPO_URL}/issues/new/choose`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between transition hover:opacity-80"
        >
          <span>Report Issue</span>
          <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
        </a>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between transition hover:opacity-80"
        >
          <span>GitHub Repo</span>
          <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
        </a>
      </div>
    </div>
  );
}
