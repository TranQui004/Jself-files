import { Check } from "lucide-react";

export function DataTable({
  headers,
  rows,
  highlightColIndex,
  codeFirstCol = false,
  stickyFirstCol = false,
  compact = false,
  minWidth = 460,
  className = "",
}: {
  headers: string[];
  rows: string[][];
  highlightColIndex?: number;
  codeFirstCol?: boolean;
  stickyFirstCol?: boolean;
  compact?: boolean;
  minWidth?: number;
  className?: string;
}) {
  const cellPad = compact ? "px-3.5 py-2.5" : "px-4 py-3";
  const headerPad = compact ? "px-3.5 py-2.5" : "px-4 py-3";

  return (
    <div
      className={`min-w-0 max-w-full overflow-hidden rounded-xl border ${className}`}
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border)",
      }}
    >
      <div className="overflow-x-auto">
        <table
          className="w-full border-collapse text-left text-xs tabular-nums"
          style={{ minWidth: `${minWidth}px` }}
        >
          <thead>
            <tr
              className="border-b font-mono text-[10.5px] uppercase tracking-[0.06em]"
              style={{
                backgroundColor: "var(--bg-rail)",
                borderColor: "var(--border)",
                color: "var(--text-muted)",
              }}
            >
              {headers.map((header, idx) => {
                const isHighlight = idx === highlightColIndex;
                const isSticky = stickyFirstCol && idx === 0;
                return (
                  <th
                    key={header}
                    scope="col"
                    className={`${headerPad} font-medium whitespace-nowrap ${
                      isSticky ? "sticky left-0 z-10 border-r" : ""
                    }`}
                    style={{
                      backgroundColor: isHighlight
                        ? "var(--col-highlight)"
                        : isSticky
                          ? "var(--bg-rail)"
                          : undefined,
                      borderColor: isSticky ? "var(--border)" : undefined,
                      color: isHighlight ? "var(--accent)" : undefined,
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {isHighlight && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: "var(--accent)" }}
                        />
                      )}
                      {header}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="group transition-colors"
                style={{ borderColor: "var(--border)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--row-hover)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "";
                }}
              >
                {row.map((cell, cIdx) => {
                  const isFirst = cIdx === 0;
                  const isHighlight = cIdx === highlightColIndex;
                  const isSticky = stickyFirstCol && isFirst;

                  return (
                    <td
                      key={cIdx}
                      className={`${cellPad} leading-relaxed ${
                        isFirst
                          ? codeFirstCol
                            ? "font-mono text-[11.5px] font-medium whitespace-nowrap"
                            : "font-medium whitespace-nowrap"
                          : ""
                      } ${isHighlight ? "font-medium" : ""} ${
                        isSticky ? "sticky left-0 z-10 border-r" : ""
                      }`}
                      style={{
                        backgroundColor: isHighlight
                          ? "var(--col-highlight)"
                          : isSticky
                            ? "var(--bg-surface)"
                            : undefined,
                        borderColor: isSticky ? "var(--border)" : undefined,
                        color: isFirst
                          ? "var(--text-primary)"
                          : isHighlight
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                      }}
                    >
                      {isHighlight ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: "var(--accent)" }}
                          />
                          <span>{cell}</span>
                        </span>
                      ) : (
                        cell
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
