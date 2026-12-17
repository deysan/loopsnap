'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import { FormRootError } from '@/components/form/form-root-error';
import { TextField } from '@/components/form/text-field';
import { Button } from '@/components/ui/button';
import { FieldGroup } from '@/components/ui/field';
import { loginSchema, type LoginData, type LoginFormValues } from '@/lib/auth/schemas';
import { submitLogin } from '@/lib/auth/submit';
import { SUBMIT_FAILED_MESSAGE } from '@/lib/forms';

type LoginFormProps = {
  /** Receives validated, trimmed data. A rejection shows a form-level error. */
  onSubmit?: (data: LoginData) => Promise<void>;
};

export function LoginForm({ onSubmit = submitLogin }: LoginFormProps) {
  const form = useForm<LoginFormValues, unknown, LoginData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const { isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (data) => {
    try {
      await onSubmit(data);
    } catch {
      form.setError('root', { message: SUBMIT_FAILED_MESSAGE });
    }
  });

  return (
    // noValidate and the disabled fieldset: see SignupForm.
    <form noValidate onSubmit={(event) => void submit(event)}>
      <fieldset disabled={isSubmitting} className="contents">
        <FieldGroup>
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
          <FormRootError error={form.formState.errors.root} />
          <Button type="submit" className="w-full">
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </Button>
        </FieldGroup>
      </fieldset>
    </form>
  );
}
