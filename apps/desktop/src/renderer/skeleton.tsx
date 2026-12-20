/** Static placeholder rows matching the final layout height so nothing jumps while loading. */
export function SkeletonRows({ rows = 3, label = "Loading", compact = false }: { rows?: number; label?: string; compact?: boolean }) {
  return (
    <div className={`skeleton-list${compact ? " skeleton-compact" : ""}`} role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton-row" key={i} aria-hidden="true">
          <span className="skeleton-bar skeleton-title" />
          {!compact && <span className="skeleton-bar skeleton-meta" />}
        </div>
      ))}
    </div>
  );
}
