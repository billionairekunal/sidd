// Grey boxes in the shape of the coming rows, instead of a "Loading…" line: the screen looks ready at once.
export default function Skeleton({ rows = 4 }) {
  return (
    <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 rounded-lg bg-surface-container animate-pulse" style={{ opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  );
}
