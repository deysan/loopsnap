import { Card } from '@/components/ui/card';

/** Holds the place of the first post while the feed loads. */
export function FeedSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading posts…</span>
      <Card aria-hidden className="gap-0 py-0 motion-safe:animate-pulse">
        <div className="flex items-center gap-3 p-4">
          <div className="size-8 rounded-full bg-muted" />
          <div className="h-4 w-32 rounded bg-muted" />
        </div>
        <div className="aspect-square bg-muted" />
        <div className="space-y-2 p-4">
          <div className="h-4 w-20 rounded bg-muted" />
          <div className="h-4 w-3/4 rounded bg-muted" />
        </div>
      </Card>
    </div>
  );
}
