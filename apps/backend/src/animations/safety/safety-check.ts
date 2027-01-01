/** What is about to leave the app. */
export interface SafetyRequest {
  /** The stored photo, in any format that sharp reads. */
  image: Buffer;
  /** The user's own text, if there is one. Private: it must not get into errors or logs. */
  prompt: string | null;
}

/** `blame`: what the user has to change. `categories` are for developers. */
export type SafetyVerdict =
  | { result: 'allowed' }
  | { result: 'refused'; blame: 'prompt' | 'photo' | 'both'; categories: string[] };

/**
 * Decides whether a photo and a prompt may go to the companies behind the styles of fal (ADR 0014).
 * "Allowed" means that nothing was found, not that there is nothing: the ADR lists the gaps.
 */
export interface SafetyCheck {
  /** Rejects with a `SafetyCheckError` when there is no verdict. That never means "allowed". */
  check(request: SafetyRequest, signal: AbortSignal): Promise<SafetyVerdict>;
}

/** There is no verdict. `code` is a short code for the log, never the text of an answer. */
export class SafetyCheckError extends Error {
  constructor(readonly code: string) {
    super(`Safety check: ${code}`);
    this.name = 'SafetyCheckError';
  }
}
