import { assertServersAreOurs, loadStack } from '../../scripts/e2e-stack.mjs';

/** Playwright runs this after its servers have answered and before the first test. */
export default function globalSetup(): void {
  if (!process.env.CI) assertServersAreOurs(loadStack());
}
