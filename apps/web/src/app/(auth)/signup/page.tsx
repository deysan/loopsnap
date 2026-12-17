import type { Metadata } from 'next';

import { AuthCard } from '@/components/auth/auth-card';
import { AuthHeader } from '@/components/auth/auth-header';
import { SignupForm } from '@/components/auth/signup-form';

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
        href="/login"
      />
      <AuthCard title="Create account" description="Enter your information to create a new account">
        <SignupForm />
      </AuthCard>
    </>
  );
}
