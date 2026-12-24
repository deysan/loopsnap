import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

type LoadErrorProps = {
  message: string;
  onRetry: () => void;
  /** Another try is on its way. */
  isRetrying: boolean;
};

/** Stands in for something that could not be loaded, and offers another try. */
export function LoadError({ message, onRetry, isRetrying }: LoadErrorProps) {
  return (
    <Card>
      <CardContent role="alert" className="space-y-3">
        <p>{message}</p>
        <Button type="button" variant="outline" disabled={isRetrying} onClick={onRetry}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}
