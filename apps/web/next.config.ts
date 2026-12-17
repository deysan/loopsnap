import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Next.js writes an AGENTS.md during `next dev` with rules for coding agents, including
  // following its upgrade reminders. This repo's agent rules live in CLAUDE.md, and versions
  // change only through docs/stack.md and a ticket, so both generators are off.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
