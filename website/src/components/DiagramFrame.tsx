import { THEMED_DIAGRAMS, type DiagramId } from "../data/themedDiagrams";

export type { DiagramId };

export function ThemedDiagram({
  id,
  caption,
  className = "",
}: {
  id: DiagramId;
  caption?: string;
  className?: string;
}) {
  const asset = THEMED_DIAGRAMS[id];

  return (
    <figure className={`w-full ${className}`}>
      {asset.minMobileWidth ? (
        <>
          <div className="overflow-x-auto pb-2">
            <div
              className={`themed-svg td-${asset.prefix} md:min-w-0`}
              style={{ minWidth: `${asset.minMobileWidth}px` }}
              dangerouslySetInnerHTML={{ __html: asset.svg }}
            />
          </div>
          <p
            className="mt-1 text-center font-mono text-[10px] md:hidden"
            style={{ color: "var(--text-muted)" }}
          >
            Scroll horizontally to view full diagram →
          </p>
        </>
      ) : (
        <div
          className={`themed-svg td-${asset.prefix}`}
          dangerouslySetInnerHTML={{ __html: asset.svg }}
        />
      )}

      {caption && (
        <figcaption
          className="mt-3 text-center font-mono text-[11px] leading-relaxed"
          style={{ color: "var(--text-muted)" }}
        >
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
