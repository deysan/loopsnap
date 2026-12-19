'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';

import { FormRootError } from '@/components/form/form-root-error';
import { TextField } from '@/components/form/text-field';
import { useRestoreFocusAfterSubmit } from '@/components/form/use-restore-focus-after-submit';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { signupSchema, type SignupData, type SignupFormValues } from '@/lib/auth/schemas';
import { submitSignup } from '@/lib/auth/submit';
import { SUBMIT_FAILED_MESSAGE } from '@/lib/forms';

type SignupFormProps = {
  /** Receives validated, trimmed data. A rejection shows a form-level error. */
  onSubmit?: (data: SignupData) => Promise<void>;
};

export function SignupForm({ onSubmit = submitSignup }: SignupFormProps) {
  const form = useForm<SignupFormValues, unknown, SignupData>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  });
  const { isSubmitting, errors } = form.formState;
  const submitButton = useRef<HTMLButtonElement>(null);
  useRestoreFocusAfterSubmit({ isSubmitting, errors }, submitButton);

  const submit = form.handleSubmit(async (data) => {
    try {
      await onSubmit(data);
    } catch {
      form.setError('root', { message: SUBMIT_FAILED_MESSAGE });
    }
  });

  return (
    // noValidate: the schema is the only validator, so the browser's own bubbles never hide our errors.
    <form noValidate onSubmit={(event) => void submit(event)}>
      {/* A native disabled fieldset, not RHF's `disabled`: RHF leaves disabled fields out of the submitted
          data, and `isSubmitting` turns true before validation runs, so the handler would get `{}`. */}
      <fieldset disabled={isSubmitting} className="contents">
        <FieldGroup>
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
          <FormRootError error={errors.root} />
          <Button ref={submitButton} type="submit" className="w-full">
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </Button>
        </FieldGroup>
      </fieldset>
    </form>
  );
}
