---
name: infra-change
description: Safe rules for any cloud, CI/CD, DNS, Docker or Terraform change - plan, cost estimate, least privilege, read-only checks, human approval before apply or deploy. Use for tickets in epics 13, 14, 16 and B.10, and whenever a change touches AWS, Vercel, GitHub settings or production.
---

# Infrastructure changes

Cloud mistakes cost money and are hard to undo, so this skill adds rules on top of the normal ticket flow.

## Always

1. **Plan before touching anything**. In the ticket file, write `## Infra plan`: resources to create, change or delete; region; naming and tags (`project=<project name from CLAUDE.md>`, `env=staging|prod`, `managed-by=agent`); IAM permissions needed (least privilege); network exposure (what is public and why).
2. **Cost estimate**: monthly cost per resource and total, and which part is free tier for how long. Flag anything over the budget in `docs/workflow.md`.
3. **Rollback**: how to undo each step, and what data could be lost.
4. **Human gate**: the agent may run read-only commands (`aws … describe/list/get`, `terraform plan`, `vercel inspect`, `gh api` GET) freely. The human approves, in chat, before: `terraform apply`, any console or CLI command that creates, changes or deletes resources, DNS changes, production deploys, and anything that starts recurring cost.
5. **Secrets**: never create, print or store secret values. Reference them by name (SSM parameter, Secrets Manager ARN, GitHub secret name, Vercel env name) and ask the human to set the value.

## Course console steps (epics 13–14)

The course clicks through the AWS console. For those tickets:
- turn the lesson into a numbered runbook in the ticket file with exact settings to choose;
- the human does the console steps;
- afterwards, the agent checks the result with read-only CLI calls and `curl`, and records the actual resource ids and settings in `docs/architecture.md` (no secrets).

## Terraform (epic 16 onward)

- Remote state in S3 with locking. One root per environment; shared modules.
- `terraform fmt -check`, `terraform validate` and `terraform plan` run in CI on every PR that touches `infra/`. Put the plan summary in the PR.
- Import resources created by hand before managing them; never recreate a database to "clean up".
- `prevent_destroy` on databases and media buckets.

## CI/CD

- GitHub Actions to AWS through OIDC roles scoped to one repo and branch, no long-lived access keys.
- Deploys run migrations as a separate, logged step before the new version takes traffic.
- Every deploy job prints the version (commit SHA) it deployed; `/api/health` returns it.

## After the change

- Verify with read-only checks and a production smoke test (health, sign in, load feed).
- Update `docs/architecture.md`, the runbook and the cost table.
- Note the actual monthly cost after the first billing data arrives (follow-up in the next epic report).
