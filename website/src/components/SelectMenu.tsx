import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  meta?: string;
}

export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((i) => (i + 1) % options.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex((i) => (i - 1 + options.length) % options.length);
      } else if (e.key === "Home") {
        e.preventDefault();
        setHighlightedIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setHighlightedIndex(options.length - 1);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = options[highlightedIndex];
        if (opt) {
          onChange(opt.value);
          setOpen(false);
        }
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, options, value, highlightedIndex, onChange]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border px-3.5 font-mono text-xs transition-colors hover:border-[var(--border-strong)]"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: open ? "var(--border-strong)" : "var(--border)",
          color: "var(--text-primary)",
        }}
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronsUpDown
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: "var(--text-muted)" }}
        />
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 top-full z-30 mt-1.5 w-full min-w-[180px] overflow-hidden rounded-lg border p-1"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightedIndex;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightedIndex(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 font-mono text-xs transition-colors"
                style={{
                  backgroundColor: isHighlighted
                    ? "var(--bg-elevated)"
                    : "transparent",
                  color: isSelected
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
                  fontWeight: isSelected ? 600 : 400,
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{opt.label}</span>
                  {opt.meta && (
                    <span
                      className="text-[10.5px] tabular-nums"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {opt.meta}
                    </span>
                  )}
                </span>
                {isSelected && (
                  <Check
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: "var(--text-primary)" }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
