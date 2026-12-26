import { useEffect, useRef, useState } from "react";
import { ThemedDiagram, type DiagramId } from "./DiagramFrame";

const STEPS: {
  id: number;
  num: string;
  title: string;
  description: string;
  meta: string;
  diagramId: DiagramId;
}[] = [
  {
    id: 0,
    num: "01",
    title: "Chunked uploads & 0-byte dedup",
    description:
      "Files are hashed in a Web Worker before transfer—matching blobs create a new share link instantly with zero bytes uploaded.",
    meta: "SHA-256 · Web Worker · 0 B duplicate writes",
    diagramId: "how-it-works-1",
  },
  {
    id: 1,
    num: "02",
    title: "Zero-Knowledge E2EE sealing",
    description:
      "Client-side 4 MiB AES-256-GCM chunks seal both file contents and filenames; the #k= decryption key never leaves your browser.",
    meta: "AES-256-GCM · 6-byte AAD · #k= fragment",
    diagramId: "how-it-works-2",
  },
  {
    id: 2,
    num: "03",
    title: "Hard 9.0 GB Quota Guard",
    description:
      "Counts every ready and pending blob to keep a 1.0 GB safety margin below Cloudflare R2’s 10 GB Free Tier.",
    meta: "9.0 GB hard cap · HTTP 507 · $1 & 8 GB alerts",
    diagramId: "how-it-works-3",
  },
];

export function HowItWorksBoard() {
  const [activeStep, setActiveStep] = useState(0);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    let rafId = 0;

    const updateActiveStep = () => {
      rafId = 0;
      const anchorY = window.innerHeight * 0.45;
      let nextIdx = 0;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (let i = 0; i < stepRefs.current.length; i++) {
        const el = stepRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          nextIdx = i;
          bestDistance = 0;
          break;
        }
        const midpoint = rect.top + rect.height / 2;
        const distance = Math.abs(midpoint - anchorY);
        if (distance < bestDistance) {
          bestDistance = distance;
          nextIdx = i;
        }
      }

      setActiveStep((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    const onScrollOrResize = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateActiveStep);
      }
    };

    updateActiveStep();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  const current = STEPS[activeStep] ?? STEPS[0];

  return (
    <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
      {/* Left column: scrollable step content */}
      <div className="lg:col-span-5">
        {STEPS.map((step, idx) => {
          const active = idx === activeStep;
          return (
            <div
              key={step.id}
              ref={(el) => {
                stepRefs.current[idx] = el;
              }}
              data-step-index={idx}
              onClick={() => {
                setActiveStep(idx);
                stepRefs.current[idx]?.scrollIntoView({
                  behavior: "smooth",
                  block: "center",
                });
              }}
              className="cursor-pointer border-l-2 py-8 pl-5 transition-colors lg:flex lg:min-h-[380px] lg:flex-col lg:justify-center lg:py-16 lg:pl-7"
              style={{
                borderColor: active ? "var(--accent)" : "var(--border)",
              }}
            >
              <div className="flex items-center gap-3">
                <span
                  className="font-mono text-[11px] font-semibold"
                  style={{
                    color: active ? "var(--accent)" : "var(--text-muted)",
                  }}
                >
                  {step.num}
                </span>
                <span
                  className="h-px flex-1"
                  style={{ backgroundColor: "var(--border)" }}
                />
              </div>

              <h3
                className="mt-3 text-lg font-semibold tracking-[-0.02em] transition-colors sm:text-xl"
                style={{
                  color: active ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {step.title}
              </h3>

              <p
                className="mt-2.5 text-sm leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                {step.description}
              </p>

              <p
                className="mt-4 font-mono text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                {step.meta}
              </p>

              {/* Inline diagram on mobile/tablet */}
              <div className="mt-8 lg:hidden">
                <ThemedDiagram id={step.diagramId} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Right column: sticky unframed illustration on desktop */}
      <div className="hidden lg:sticky lg:top-24 lg:col-span-7 lg:flex lg:min-h-[420px] lg:items-center">
        <div
          key={current.diagramId}
          className="mx-auto w-full max-w-[520px] transition-opacity duration-300"
        >
          <ThemedDiagram id={current.diagramId} />
        </div>
      </div>
    </div>
  );
}
