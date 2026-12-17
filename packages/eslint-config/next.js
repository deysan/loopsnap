// Flat config for the Next.js app: our base plus Next's own config
// (React, React Hooks, import, jsx-a11y and @next/next rules, Core Web Vitals as errors).
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import { defineConfig } from 'eslint/config';
import { base } from './base.js';

/** @param {{ tsconfigRootDir: string }} options */
export function next(options) {
  return defineConfig(nextCoreWebVitals, base(options));
}
