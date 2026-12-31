import {
  ANIMATION_CLOSED_REASONS,
  ANIMATION_PRESETS,
  ANIMATION_STATUSES,
  POST_MEDIA_TYPES,
  REPORT_REASONS as SHARED_REPORT_REASONS,
} from '@repo/trpc/schemas';
import { describe, expect, it } from 'vitest';

import { MEDIA_TYPES, REPORT_REASONS } from '../posts/posts.schema.js';
import { CLOSED_REASONS, PRESETS, STATUSES } from './animations.schema.js';

describe('the lists in the database schema', () => {
  it.each([
    ['presets', PRESETS, ANIMATION_PRESETS],
    ['statuses', STATUSES, ANIMATION_STATUSES],
    ['closed reasons', CLOSED_REASONS, ANIMATION_CLOSED_REASONS],
    ['media types', MEDIA_TYPES, POST_MEDIA_TYPES],
    ['reasons of a report', REPORT_REASONS, SHARED_REPORT_REASONS],
  ])('have the same %s as the contract', (_name, stored, shared) => {
    expect(stored).toEqual(shared);
  });
});
