import { useState } from "react";
import { Plus } from "lucide-react";
import { FAQ_ITEMS } from "../data/content";

export function FaqAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div
      className="divide-y border-y"
      style={{ borderColor: "var(--border)" }}
    >
      {FAQ_ITEMS.map((item, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div key={item.q} style={{ borderColor: "var(--border)" }}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              className="flex w-full items-center justify-between gap-4 py-4 text-left text-sm font-medium transition hover:opacity-85"
              style={{ color: "var(--text-primary)" }}
            >
              <span>{item.q}</span>
              <Plus
                className="h-4 w-4 shrink-0 transition-transform duration-200"
                style={{
                  color: isOpen ? "var(--accent)" : "var(--text-muted)",
                  transform: isOpen ? "rotate(45deg)" : "rotate(0deg)",
                }}
              />
            </button>
            <div className="accordion-grid" data-open={isOpen ? "true" : "false"}>
              <div className="accordion-inner">
                <p
                  className="pb-5 pr-8 text-sm leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {item.a}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
