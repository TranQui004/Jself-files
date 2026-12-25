import { Fragment, type ReactNode } from "react";

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:")
  );
}

function renderInline(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern =
    /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const raw = match[0];
    if (raw.startsWith("`") && raw.endsWith("`")) {
      tokens.push(
        <code
          key={key++}
          className="rounded border px-1 py-0.5 font-mono text-[0.85em]"
          style={{
            backgroundColor: "var(--bg-well)",
            borderColor: "var(--border)",
            color: "var(--text-primary)",
          }}
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith("**") && raw.endsWith("**")) {
      tokens.push(
        <strong
          key={key++}
          className="font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {renderInline(raw.slice(2, -2))}
        </strong>,
      );
    } else if (raw.startsWith("~~") && raw.endsWith("~~")) {
      tokens.push(
        <del key={key++} className="line-through" style={{ color: "var(--text-muted)" }}>
          {renderInline(raw.slice(2, -2))}
        </del>,
      );
    } else if (raw.startsWith("*") && raw.endsWith("*")) {
      tokens.push(
        <em key={key++} className="italic" style={{ color: "var(--text-primary)" }}>
          {renderInline(raw.slice(1, -1))}
        </em>,
      );
    } else if (raw.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
      if (linkMatch && isSafeHref(linkMatch[2])) {
        tokens.push(
          <a
            key={key++}
            href={linkMatch[2].trim()}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="underline underline-offset-2 transition hover:opacity-80"
            style={{ color: "var(--accent)" }}
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        tokens.push(raw);
      }
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

export function SafeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const fenceMatch = /^```(\w*)\s*$/.exec(line);
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <div
          key={key++}
          className="overflow-hidden rounded-lg border"
          style={{
            backgroundColor: "var(--bg-code)",
            borderColor: "var(--border)",
          }}
        >
          {lang && (
            <div
              className="border-b px-3 py-1 font-mono text-[10px] uppercase tracking-wider"
              style={{
                backgroundColor: "var(--bg-rail)",
                borderColor: "var(--border)",
                color: "var(--text-muted)",
              }}
            >
              {lang}
            </div>
          )}
          <pre
            className="overflow-x-auto p-3.5 font-mono text-xs leading-6"
            style={{ color: "var(--text-primary)" }}
          >
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>,
      );
      continue;
    }

    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push(<hr key={key++} style={{ borderColor: "var(--border)" }} />);
      i++;
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const classByLevel: Record<number, string> = {
        1: "text-xl font-semibold tracking-[-0.02em] border-b pb-2",
        2: "text-lg font-semibold tracking-[-0.02em] pt-2",
        3: "text-base font-medium pt-1",
        4: "text-sm font-medium",
        5: "text-xs font-medium uppercase tracking-wider",
        6: "text-xs font-medium uppercase tracking-wider",
      };
      blocks.push(
        <div
          key={key++}
          className={classByLevel[level]}
          style={{
            color: level === 6 ? "var(--text-muted)" : "var(--text-primary)",
            borderColor: "var(--border)",
          }}
        >
          {renderInline(text)}
        </div>,
      );
      i++;
      continue;
    }

    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={key++}
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: "var(--border)" }}
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr
                className="border-b"
                style={{
                  backgroundColor: "var(--bg-rail)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              >
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-medium">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border)",
                  }}
                >
                  {headers.map((_, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-2"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {renderInline(row[ci] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="border-l-2 pl-3.5 text-sm italic"
          style={{
            borderColor: "var(--border-strong)",
            color: "var(--text-secondary)",
          }}
        >
          {quoteLines.map((ql, qi) => (
            <Fragment key={qi}>
              {qi > 0 && <br />}
              {renderInline(ql)}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={key++}
          className="list-disc space-y-1 pl-5 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={key++}
          className="list-decimal space-y-1 pl-5 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|\s*>\s?|\s*[-*+]\s+|\s*\d+\.\s+|\s*(?:---|\*\*\*|___)\s*$)/.test(
        lines[i],
      )
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p
        key={key++}
        className="text-sm leading-6"
        style={{ color: "var(--text-secondary)" }}
      >
        {paraLines.map((pl, pi) => (
          <Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-4 break-words">{blocks}</div>;
}
