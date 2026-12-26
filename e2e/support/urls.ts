import { loadStack } from '../../scripts/e2e-stack.mjs';

const { webUrl, apiUrl } = loadStack();

/**
 * Where the stack under test listens: ports 3000 and 4000, or the own ports of an extra git
 * worktree. The browser only ever talks to the web app.
 */
export const WEB_URL = webUrl;
export const API_URL = apiUrl;
