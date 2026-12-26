import { type ReactNode, useMemo, useState } from "react";
import { Check, Copy, FileCode2, Sparkles, Terminal } from "lucide-react";

const SHELL_CMDS = new Set([
  "git",
  "cd",
  "pnpm",
  "cf",
  "npx",
  "wrangler",
  "docker",
  "node",
  "curl",
  "cp",
  "npm",
  "openssl",
]);

function inferKind(label?: string): "prompt" | "config" | "shell" {
  const lower = (label ?? "").toLowerCase();
  if (lower.includes("prompt")) return "prompt";
  if (lower.includes(".env") || lower.includes("caddy")) return "config";
  return "shell";
}

function inferBadge(label?: string): string | null {
  const lower = (label ?? "").toLowerCase();
  if (lower.includes("prompt")) return "PROMPT";
  if (lower.includes(".env")) return "ENV";
  if (lower.includes("caddy")) return "CADDY";
  if (lower.includes("post ")) return "HTTP";
  if (lower.includes("curl")) return "CURL";
  if (lower.includes("powershell")) return "SHELL";
  return "BASH";
}

function tokenizeLine(line: string, kind: "prompt" | "config" | "shell"): ReactNode {
  if (line.length === 0) return "\u00a0";

  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) {
    return <span style={{ color: "var(--syn-comment)" }}>{line}</span>;
  }

  if (kind === "prompt") {
    return <span style={{ color: "var(--text-primary)" }}>{line}</span>;
  }

  // Highlight KEY=VALUE lines for .env configs
  if (kind === "config") {
    const eqMatch = /^(\s*)([A-Z0-9_]+)(=)(.*)$/.exec(line);
    if (eqMatch) {
      const [, indent, key, eq, val] = eqMatch;
      return (
        <>
          {indent}
          <span style={{ color: "var(--syn-key)" }}>{key}</span>
          <span style={{ color: "var(--syn-punct)" }}>{eq}</span>
          <span style={{ color: "var(--syn-string)" }}>{val}</span>
        </>
      );
    }
  }

  // Lightweight safe shell tokenizer (zero dangerouslySetInnerHTML)
  const tokenRegex =
    /("[^"]*"|'[^']*'|https?:\/\/\S+|<[^>]+>|--?[A-Za-z][A-Za-z0-9_-]*|[\\|;&]+|\S+|\s+)/g;
  const parts = line.match(tokenRegex) ?? [line];
  let seenCmd = false;

  return parts.map((part, idx) => {
    if (/^\s+$/.test(part)) return part;

    if (part.startsWith('"') || part.startsWith("'") || /^https?:\/\//.test(part)) {
      return (
        <span key={idx} style={{ color: "var(--syn-string)" }}>
          {part}
        </span>
      );
    }
    if (part.startsWith("<") && part.endsWith(">")) {
      return (
        <span key={idx} style={{ color: "var(--syn-key)" }}>
          {part}
        </span>
      );
    }
    if (/^--?[A-Za-z]/.test(part)) {
      return (
        <span key={idx} style={{ color: "var(--syn-flag)" }}>
          {part}
        </span>
      );
    }
    if (/^[\\|;&]+$/.test(part)) {
      seenCmd = false;
      return (
        <span key={idx} style={{ color: "var(--syn-punct)" }}>
          {part}
        </span>
      );
    }
    if (!seenCmd && SHELL_CMDS.has(part)) {
      seenCmd = true;
      return (
        <span key={idx} style={{ color: "var(--syn-cmd)" }}>
          {part}
        </span>
      );
    }
    seenCmd = true;
    return <span key={idx}>{part}</span>;
  });
}

export function CodeBlock({
  code,
  label,
  showLineNumbers,
  className = "",
}: {
  code: string;
  label?: string;
  showLineNumbers?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const kind = inferKind(label);
  const badge = inferBadge(label);
  const lines = useMemo(() => code.split("\n"), [code]);
  const useLineNumbers = showLineNumbers ?? (kind !== "prompt" && lines.length > 1);

  const HeaderIcon =
    kind === "prompt" ? Sparkles : kind === "config" ? FileCode2 : Terminal;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <div
      className={`min-w-0 max-w-full overflow-hidden rounded-xl border ${className}`}
      style={{
        backgroundColor: "var(--bg-code)",
        borderColor: "var(--border)",
      }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-3.5 py-2"
        style={{
          backgroundColor: "var(--bg-rail)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <HeaderIcon
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: "var(--text-muted)" }}
          />
          <span
            className="truncate font-mono text-[11px] font-medium"
            style={{ color: "var(--text-secondary)" }}
          >
            {label ?? "shell"}
          </span>
          {badge && (
            <span
              className="hidden rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.06em] sm:inline-block"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
                color: "var(--text-muted)",
              }}
            >
              {badge}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition hover:opacity-85"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: copied ? "var(--accent)" : "var(--border)",
            color: copied ? "var(--accent)" : "var(--text-secondary)",
          }}
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>

      <pre
        className="w-full max-w-full overflow-x-auto py-3.5 font-mono text-[12px] leading-[1.7]"
        style={{ color: "var(--text-primary)" }}
      >
        <code className="block min-w-max">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className={`flex ${useLineNumbers ? "px-3" : "px-4"}`}
            >
              {useLineNumbers && (
                <span
                  aria-hidden="true"
                  className="mr-4 inline-block w-5 shrink-0 select-none text-right text-[11px] tabular-nums"
                  style={{ color: "var(--text-muted)" }}
                >
                  {idx + 1}
                </span>
              )}
              <span className="flex-1 whitespace-pre">
                {tokenizeLine(line, kind)}
              </span>
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}
