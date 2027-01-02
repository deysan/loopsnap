import type { LoggerService } from '@nestjs/common';

const MINUTE = 60_000;

/** Why the client IP of a request does not count, as the warning says it. */
const REASONS = {
  missing: 'without the secret',
  wrong: 'with a wrong secret',
  repeated: 'with the secret sent more than once',
  noIp: 'with the right secret, but without a usable IP',
} as const;
export type UntrustedReason = keyof typeof REASONS;

/**
 * Counts the auth requests whose client IP does not count, and logs one warning a minute: when the web app
 * has no secret or an old one, all users share one limit and most of them cannot sign in. Never a value
 * from a request.
 */
export class UntrustedRequests {
  private readonly counts = new Map<UntrustedReason, number>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly logger: Pick<LoggerService, 'warn'>) {}

  add(reason: UntrustedReason): void {
    this.counts.set(reason, (this.counts.get(reason) ?? 0) + 1);
    // It must not keep a process alive that wants to end.
    this.timer ??= setTimeout(() => this.report(), MINUTE).unref();
  }

  private report(): void {
    const total = [...this.counts.values()].reduce((sum, count) => sum + count, 0);
    const reasons = [...this.counts].map(([reason, count]) => `${count} ${REASONS[reason]}`);
    this.counts.clear();
    this.timer = undefined;
    this.logger.warn(
      `${total} requests to /api/auth/* in the last minute had no trusted client IP and shared one limit: ` +
        `${reasons.join(', ')}. Either PROXY_SECRET of the web app is missing or old, or it runs outside ` +
        'of Vercel, or somebody calls the API directly.',
    );
  }
}
