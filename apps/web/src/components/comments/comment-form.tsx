'use client';

import { COMMENT_MAX_LENGTH, commentTextSchema, type Comment } from '@repo/trpc/schemas';
import { LoaderCircle } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { requestErrorMessage } from '@/lib/api-errors';

import { useAddComment } from './use-comments';

export const ADD_COMMENT_FAILED_MESSAGE = 'The comment could not be posted. Please try again.';

type CommentFormProps = {
  postId: string;
  onAdded: (comment: Comment) => void;
};

/**
 * The field and the "Post" button under the comments. The text stays in the field until the server
 * has stored it, so a failure loses nothing. The field is never disabled, because that would drop
 * the focus.
 */
export function CommentForm({ postId, onAdded }: CommentFormProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const { mutateAsync: addComment, isPending } = useAddComment(postId);
  const field = useRef<HTMLInputElement>(null);
  // `isPending` arrives with the next render, which can be after the second click of a double click.
  const isSending = useRef(false);

  async function send(): Promise<void> {
    if (isSending.current) return;
    const parsed = commentTextSchema.safeParse(text);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }

    isSending.current = true;
    setError(undefined);
    // From the button, which is about to be disabled.
    field.current?.focus();
    try {
      const comment = await addComment({ postId, text: parsed.data });
      setText('');
      onAdded(comment);
    } catch (failure) {
      setError(requestErrorMessage(failure, ADD_COMMENT_FAILED_MESSAGE));
    } finally {
      isSending.current = false;
    }
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send();
  };

  return (
    <form onSubmit={submit} noValidate aria-busy={isPending} className="space-y-2">
      <div className="flex items-center gap-2">
        <Input
          ref={field}
          aria-label="Add a comment"
          placeholder="Add a comment…"
          autoComplete="off"
          maxLength={COMMENT_MAX_LENGTH}
          value={text}
          readOnly={isPending}
          onChange={(event) => {
            setText(event.target.value);
            setError(undefined);
          }}
        />
        <Button type="submit" disabled={isPending || text.trim() === ''}>
          {isPending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
          Post
        </Button>
      </div>
      <FieldError>{error}</FieldError>
    </form>
  );
}
