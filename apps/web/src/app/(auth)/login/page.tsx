import type { Metadata } from 'next';

import { AuthCard } from '@/components/auth/auth-card';
import { AuthHeader } from '@/components/auth/auth-header';
import { LoginForm } from '@/components/auth/login-form';
import { SIGNUP_PATH } from '@/lib/auth/routes';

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
        href={SIGNUP_PATH}
      />
      <AuthCard title="Sign in" description="Enter your credentials to access your account">
        <LoginForm />
      </AuthCard>
    </>
  );
}
