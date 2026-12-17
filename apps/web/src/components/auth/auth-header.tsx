import Link from 'next/link';

type AuthHeaderProps = {
  title: string;
  prompt: string;
  linkLabel: string;
  href: '/login' | '/signup';
};

export function AuthHeader({ title, prompt, linkLabel, href }: AuthHeaderProps) {
  return (
    <header className="text-center">
      <h1 className="text-3xl font-extrabold tracking-tight text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {prompt}{' '}
        <Link
          href={href}
          className="font-medium text-primary underline underline-offset-4 hover:text-primary/80"
        >
          {linkLabel}
        </Link>
      </p>
    </header>
  );
}
