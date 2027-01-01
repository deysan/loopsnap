import { inject } from 'vitest';

// Runs before each integration test file is imported, so `ConfigModule` (which validates the
// environment when `AppModule` is first evaluated) sees the container's database.
process.env.DATABASE_URL = inject('databaseUrl');
// A developer's root env file may say `real`, and a test must never spend money.
process.env.ANIMATION_PROVIDER = 'mock';
// Nor may its limits change a result. Tests of the limits set their own.
process.env.ANIMATION_DAILY_BUDGET_USD = '1000';
process.env.ANIMATION_FAL_ENABLED = 'true';
process.env.ANIMATION_DAILY_LOOPS_PER_USER = '3';
process.env.ANIMATION_ATTEMPTS_PER_10_MINUTES = '10';
