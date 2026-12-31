import { SparklesIcon } from 'lucide-react';

/** Tells everybody that a loop was made by AI. Belongs to every loop, wherever it plays. */
export function AiLabel() {
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <SparklesIcon aria-hidden className="size-3.5" />
      <span>AI-generated</span>
    </p>
  );
}
