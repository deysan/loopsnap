import type { Metadata } from 'next';

import { AuthCard } from '@/components/auth/auth-card';
import { AuthHeader } from '@/components/auth/auth-header';

export const metadata: Metadata = {
  title: 'Sign in',
};

export default function LoginPage() {
  return (
    <>
      <AuthHeader
        title="Sign in to your account"
        prompt="Don't have an account?"
        linkLabel="Create one"
        href="/signup"
      />
      <AuthCard title="Sign in" description="Enter your credentials to access your account" />
    </>
  );
}
