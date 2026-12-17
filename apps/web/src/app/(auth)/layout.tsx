import type { ReactNode } from 'react';

// Shared frame for the sign-up and sign-in pages. The (auth) route group adds no URL segment.
export default function AuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-8">{children}</div>
    </main>
  );
}
