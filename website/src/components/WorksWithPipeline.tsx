import { ECOSYSTEM_LOGOS } from "../data/content";
import { ThemedDiagram } from "./DiagramFrame";

export function WorksWithPipeline() {
  return (
    <div className="space-y-0">
      {/* Row 1: 5 Official AI Agent Nodes */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
        {ECOSYSTEM_LOGOS.map((item, idx) => {
          const invertClass =
            item.invertMode === "dark-invert"
              ? "logo-dark-invert"
              : item.invertMode === "light-invert"
                ? "logo-light-invert"
                : "";
          return (
            <div
              key={item.name}
              className="agent-node-pulse flex items-center justify-center gap-2.5 rounded-lg border px-3 py-3 transition"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
                animationDelay: `${idx * 1.4}s`,
              }}
            >
              <img
                src={item.logo}
                alt=""
                width={18}
                height={18}
                className={`h-[18px] w-[18px] shrink-0 object-contain ${invertClass}`}
              />
              <span
                className="truncate text-xs font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                {item.name}
              </span>
            </div>
          );
        })}
      </div>

      {/* Row 2: Converging Bus Connector -> SKILL.md Dispatch Node */}
      <div className="hidden flex-col items-center md:flex" aria-hidden="true">
        <svg
          viewBox="0 0 900 44"
          className="h-11 w-full"
          fill="none"
          preserveAspectRatio="none"
        >
          <path
            d="M90 0V18H810V0M270 0V18M450 0V44M630 0V18"
            stroke="var(--iso-grid)"
            strokeWidth="1.5"
          />
          <circle cx="450" cy="18" r="3.5" fill="var(--accent)" />
        </svg>
        <div
          className="inline-flex items-center gap-2 rounded-full border px-4 py-1.5 font-mono text-[11px]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: "var(--accent)" }}
          />
          <span>SKILL.md · 1-Prompt Agent Dispatch</span>
        </div>
        <div
          className="h-5 w-px"
          style={{ backgroundColor: "var(--iso-grid)" }}
        />
      </div>

      {/* Row 3: Animated Isometric Execution Pipeline */}
      <div className="pt-4 md:pt-0">
        <ThemedDiagram id="works-with-iso" className="mx-auto max-w-3xl" />
      </div>
    </div>
  );
}
