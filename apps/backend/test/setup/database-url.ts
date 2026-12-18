import { inject } from 'vitest';

// Runs before each integration test file is imported, so `ConfigModule` (which validates the
// environment when `AppModule` is first evaluated) sees the container's database.
process.env.DATABASE_URL = inject('databaseUrl');
