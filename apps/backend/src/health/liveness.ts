import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * `GET /api/live`: whether this process can answer, and nothing more. For the health check of the load
 * balancer, which replaces a task that fails it: with `/api/health`, a short failure of the database
 * would restart every task (T-13.8).
 *
 * Before Nest's router, so before the session check, which asks the database when a cookie is sent.
 */
export function serveLiveness(app: NestExpressApplication): void {
  app.getHttpAdapter().get('/api/live', (_request, response) => {
    response.json({ status: 'ok' });
  });
}
