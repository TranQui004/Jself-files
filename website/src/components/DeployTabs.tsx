import { useState } from "react";
import { DEPLOY_TABS } from "../data/content";
import { CodeBlock } from "./CodeBlock";

export function DeployTabs() {
  const [activeId, setActiveId] = useState(DEPLOY_TABS[0].id);

  const tab = DEPLOY_TABS.find((t) => t.id === activeId) ?? DEPLOY_TABS[0];
  const blockLabel =
    tab.id === "agent"
      ? "bash · AI Agent Quickstart"
      : tab.id === "cloudflare"
        ? "bash · Cloudflare Workers ($0/mo)"
        : "bash · Docker Compose";

  return (
    <div
      className="overflow-hidden rounded-xl border"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border)",
      }}
    >
      <div
        className="flex flex-wrap items-center gap-1 border-b px-3 py-2"
        style={{
          backgroundColor: "var(--bg-rail)",
          borderColor: "var(--border)",
        }}
        role="tablist"
        aria-label="Deployment methods"
      >
        {DEPLOY_TABS.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveId(item.id)}
              className="rounded-md border px-3 py-1.5 text-xs font-medium transition"
              style={{
                backgroundColor: active ? "var(--bg-surface)" : "transparent",
                borderColor: active ? "var(--border-strong)" : "transparent",
                color: active ? "var(--text-primary)" : "var(--text-secondary)",
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="space-y-3 p-4 sm:p-5">
        <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {tab.note}
        </p>
        <CodeBlock label={blockLabel} code={tab.code} showLineNumbers />
      </div>
    </div>
  );
}
