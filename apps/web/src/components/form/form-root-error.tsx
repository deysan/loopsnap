import { FieldError } from '@/components/ui/field';

type FormRootErrorProps = {
  /** `formState.errors.root` of a React Hook Form form. */
  error: { message?: string } | undefined;
};

/** A form-level error (not tied to one field), announced as an alert. Renders nothing without a message. */
export function FormRootError({ error }: FormRootErrorProps) {
  return <FieldError errors={[error]} />;
}
