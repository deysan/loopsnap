'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';

import { FormRootError } from '@/components/form/form-root-error';
import { TextField } from '@/components/form/text-field';
import { useFormSubmit } from '@/components/form/use-form-submit';
import { useHydrated } from '@/components/form/use-hydrated';
import { useRestoreFocusAfterSubmit } from '@/components/form/use-restore-focus-after-submit';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { loginSchema, type LoginData, type LoginFormValues } from '@/lib/auth/schemas';
import { authErrorMessage } from '@/lib/auth/errors';
import { HOME_PATH } from '@/lib/auth/routes';
import { submitLogin } from '@/lib/auth/submit';

type LoginFormProps = {
  /** Receives validated, trimmed data. A rejection shows a form-level error; success goes home. */
  onSubmit?: (data: LoginData) => Promise<void>;
};

export function LoginForm({ onSubmit = submitLogin }: LoginFormProps) {
  const form = useForm<LoginFormValues, unknown, LoginData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const router = useRouter();
  const { submit, isBusy } = useFormSubmit(form, {
    onSubmit,
    // replace, not push: Back should not return to a form the user no longer needs.
    onSuccess: () => router.replace(HOME_PATH),
    errorMessage: authErrorMessage,
  });
  const hydrated = useHydrated();
  const { isSubmitting, errors } = form.formState;
  const submitButton = useRef<HTMLButtonElement>(null);
  useRestoreFocusAfterSubmit({ isSubmitting, errors }, submitButton);

  return (
    // method, noValidate and the disabled fieldset: see SignupForm.
    <form method="post" noValidate onSubmit={submit}>
      <fieldset disabled={!hydrated || isBusy} className="contents">
        <FieldGroup>
          {/* At the top: a refusal from the server is about the whole form, not one field. */}
          <FormRootError error={errors.root} />
          <TextField
            control={form.control}
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="Enter your email"
          />
          <TextField
            control={form.control}
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
          />
          <Button ref={submitButton} type="submit" className="w-full">
            {isBusy ? 'Signing in…' : 'Sign in'}
          </Button>
        </FieldGroup>
      </fieldset>
    </form>
  );
}
