import type { Metadata } from 'next';

import { AuthCard } from '@/components/auth/auth-card';
import { AuthHeader } from '@/components/auth/auth-header';
import { SignupForm } from '@/components/auth/signup-form';
import { LOGIN_PATH } from '@/lib/auth/routes';

export const metadata: Metadata = {
  title: 'Create account',
};

export default function SignupPage() {
  return (
    <>
      <AuthHeader
        title="Create your account"
        prompt="Already have an account?"
        linkLabel="Sign in here"
        href={LOGIN_PATH}
      />
      <AuthCard title="Create account" description="Enter your information to create a new account">
        <SignupForm />
      </AuthCard>
    </>
  );
}
