/** Stands in for a grid of posts while it loads. */
export function GridSkeleton({ label }: { label: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="grid grid-cols-3 gap-1 motion-safe:animate-pulse sm:gap-4">
        <div className="aspect-square rounded-sm bg-muted" />
        <div className="aspect-square rounded-sm bg-muted" />
        <div className="aspect-square rounded-sm bg-muted" />
      </div>
    </div>
  );
}
