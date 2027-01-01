'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';

import { CheckboxField } from '@/components/form/checkbox-field';
import { FormRootError } from '@/components/form/form-root-error';
import { TextField } from '@/components/form/text-field';
import { useFormSubmit } from '@/components/form/use-form-submit';
import { useHydrated } from '@/components/form/use-hydrated';
import { useRestoreFocusAfterSubmit } from '@/components/form/use-restore-focus-after-submit';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { signupSchema, type SignupData, type SignupFormValues } from '@/lib/auth/schemas';
import { authErrorMessage } from '@/lib/auth/errors';
import { HOME_PATH } from '@/lib/auth/routes';
import { submitSignup } from '@/lib/auth/submit';

type SignupFormProps = {
  /** Receives validated, trimmed data. A rejection shows a form-level error; success goes home. */
  onSubmit?: (data: SignupData) => Promise<void>;
};

export function SignupForm({ onSubmit = submitSignup }: SignupFormProps) {
  const form = useForm<SignupFormValues, unknown, SignupData>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '', isAdult: false },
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
    // noValidate: the schema is the only validator, so the browser's own bubbles never hide our errors.
    // method="post": a submit before hydration goes to the browser, and a GET would put the password in the URL.
    <form method="post" noValidate onSubmit={submit}>
      {/* A native disabled fieldset, not RHF's `disabled`: RHF leaves disabled fields out of the submitted
          data, and `isSubmitting` turns true before validation runs, so the handler would get `{}`.
          Disabled until hydration too (`useHydrated`). */}
      <fieldset disabled={!hydrated || isBusy} className="contents">
        <FieldGroup>
          {/* At the top: a refusal from the server is about the whole form, not one field. */}
          <FormRootError error={errors.root} />
          <TextField
            control={form.control}
            name="name"
            label="Name"
            type="text"
            autoComplete="name"
            placeholder="Enter your full name"
          />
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
            autoComplete="new-password"
            placeholder="Create a password"
            deps="confirmPassword"
          />
          <TextField
            control={form.control}
            name="confirmPassword"
            label="Confirm Password"
            type="password"
            autoComplete="new-password"
            placeholder="Confirm your password"
          />
          <CheckboxField control={form.control} name="isAdult" label="I am 18 or older" />
          <Button ref={submitButton} type="submit" className="w-full">
            {isBusy ? 'Creating account…' : 'Create account'}
          </Button>
        </FieldGroup>
      </fieldset>
    </form>
  );
}
