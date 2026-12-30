import { inject } from 'vitest';

// Runs before each integration test file is imported, so `ConfigModule` (which validates the
// environment when `AppModule` is first evaluated) sees the container's database.
process.env.DATABASE_URL = inject('databaseUrl');
// A developer's root env file may say `real`, and a test must never spend money.
process.env.ANIMATION_PROVIDER = 'mock';
