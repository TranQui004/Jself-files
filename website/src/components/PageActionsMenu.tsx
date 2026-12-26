import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronsUpDown,
  Copy,
  FileCode2,
  MessageSquare,
  Sparkles,
} from "lucide-react";

export function PageActionsMenu({
  title,
  markdown,
  markdownUrl,
  githubUrl,
}: {
  title: string;
  markdown: string;
  markdownUrl: string;
  githubUrl: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [geminiCopied, setGeminiCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const buildAiPrompt = () =>
    `I'm reading the Jself-files documentation page "${title}" (${githubUrl}). Please help me understand or work with it:\n\n${markdown}`;

  const openChatGpt = () => {
    const prompt = encodeURIComponent(
      `Read ${githubUrl} and help me with Jself-files "${title}".`,
    );
    window.open(
      `https://chatgpt.com/?hints=search&q=${prompt}`,
      "_blank",
      "noopener,noreferrer",
    );
    setOpen(false);
  };

  const openClaude = () => {
    const prompt = encodeURIComponent(
      `Read ${githubUrl} and help me with Jself-files "${title}".`,
    );
    window.open(
      `https://claude.ai/new?q=${prompt}`,
      "_blank",
      "noopener,noreferrer",
    );
    setOpen(false);
  };

  const openGemini = async () => {
    try {
      await navigator.clipboard.writeText(buildAiPrompt());
      setGeminiCopied(true);
      window.setTimeout(() => setGeminiCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
    window.open("https://gemini.google.com/app", "_blank", "noopener,noreferrer");
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <div
        className="inline-flex h-8 overflow-hidden rounded-lg border text-xs font-medium"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
      >
        <button
          type="button"
          onClick={() => void copyMarkdown()}
          className="inline-flex items-center gap-1.5 px-3 transition hover:opacity-80"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" style={{ color: "var(--text-primary)" }} />
          ) : (
            <Copy className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
          )}
          <span>{copied ? "Copied" : "Copy page"}</span>
        </button>

        <button
          type="button"
          aria-label="More page actions"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center justify-center border-l px-2 transition hover:opacity-80"
          style={{
            borderColor: "var(--border)",
            color: "var(--text-muted)",
          }}
        >
          <ChevronsUpDown className="h-3.5 w-3.5" />
        </button>
      </div>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-1.5 w-60 overflow-hidden rounded-lg border p-1"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void copyMarkdown();
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]"
            style={{ color: "var(--text-primary)" }}
          >
            <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
            <span className="min-w-0">
              <span className="block font-medium">Copy page</span>
              <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                Markdown for LLMs
              </span>
            </span>
          </button>

          <a
            href={markdownUrl}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]"
            style={{ color: "var(--text-primary)" }}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <FileCode2
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: "var(--text-muted)" }}
              />
              <span className="min-w-0">
                <span className="block font-medium">View as Markdown</span>
                <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Open raw .md in new tab
                </span>
              </span>
            </span>
            <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
          </a>

          <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />

          <button
            type="button"
            role="menuitem"
            onClick={openChatGpt}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]"
            style={{ color: "var(--text-primary)" }}
          >
            <span className="inline-flex items-center gap-2.5">
              <MessageSquare
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: "var(--text-muted)" }}
              />
              <span className="font-medium">Open in ChatGPT</span>
            </span>
            <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={openClaude}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]"
            style={{ color: "var(--text-primary)" }}
          >
            <span className="inline-flex items-center gap-2.5">
              <Sparkles
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: "var(--text-muted)" }}
              />
              <span className="font-medium">Open in Claude</span>
            </span>
            <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void openGemini()}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]"
            style={{ color: "var(--text-primary)" }}
          >
            <span className="inline-flex items-center gap-2.5">
              <Copy
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: "var(--text-muted)" }}
              />
              <span className="font-medium">
                {geminiCopied ? "Copied for Gemini" : "Copy & open Gemini"}
              </span>
            </span>
            <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
          </button>

          <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />

          <a
            href={githubUrl}
            target="_blank"
            rel="noreferrer"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-elevated)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <span>View source on GitHub</span>
            <ArrowUpRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
          </a>
        </div>
      )}
    </div>
  );
}
