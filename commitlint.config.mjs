// Conventional Commits, checked on every local commit by the lefthook commit-msg hook (owner test).
// The squash-merge commit on main takes the PR title; CI checks that from T-0.4.
export default {
  extends: ['@commitlint/config-conventional'],
};
