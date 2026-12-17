import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const previewButtonVariants = [
  'default',
  'secondary',
  'outline',
  'ghost',
  'destructive',
  'link',
] as const;

// Temporary showcase of the UI kit (T-0.3). The auth pages (Epic 1) and the feed (Epic 5)
// replace this page, so it is a static preview: no form and nothing is submitted.
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Loopsnap</h1>
        <p className="text-muted-foreground">
          Share photos and stories, and turn a photo into a short animated loop.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>UI kit preview</CardTitle>
          <CardDescription>
            The first shadcn/ui components, styled with the light theme.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="preview-email">Email</Label>
            <Input
              id="preview-email"
              name="preview-email"
              type="email"
              placeholder="you@example.com"
              autoComplete="off"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="preview-disabled">Disabled input</Label>
            <Input
              id="preview-disabled"
              name="preview-disabled"
              type="text"
              placeholder="Not editable"
              autoComplete="off"
              disabled
            />
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          {previewButtonVariants.map((variant) => (
            <Button key={variant} type="button" variant={variant} className="capitalize">
              {variant}
            </Button>
          ))}
        </CardFooter>
      </Card>
    </main>
  );
}

// CI demo (T-0.4): app change next to an acceptance change.
