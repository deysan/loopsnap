---
name: infra-change
description: Safe rules for any cloud, CI/CD, DNS, Docker or Terraform change - plan, cost estimate, least privilege, checks that only read, human approval before apply or deploy. The agent has no access to AWS. Use for tickets in epics 13, 14, 16 and B.10, and whenever a change touches AWS, Vercel, GitHub settings or production.
---

# Infrastructure changes

Cloud mistakes cost money and are hard to undo, so this skill adds rules on top of the normal ticket flow.

For AWS, read first: [ADR 0016](../../../docs/adr/0016-api-hosting.md) and the [rules for every ticket that creates something in AWS](../../../docs/roadmap.md#rules-for-every-ticket-that-creates-something-in-aws).

## Always

1. **Plan before touching anything**. In the ticket file, write `## Infra plan`: resources to create, change or delete; region; naming and tags (`project=<project name from CLAUDE.md>`, `env=staging|prod`, `managed-by=hand|terraform`); IAM permissions needed (least privilege); network exposure (what is public and why).
2. **Cost estimate**: cost per resource and total, and what stays after deleting. For AWS also per day, with the credits left. Flag anything over the budget in `docs/workflow.md`.
3. **Rollback**: how to undo each step, and what data could be lost.
4. **No AWS access for the agent**: never run `aws` or Terraform against the account, also not to read, and never ask for a login, key or role. Write the commands for the human, who runs them and pastes the output without the account number. The commands only read, and print names instead of ARNs where they can.
5. **Human gate**: outside AWS, the agent may run read-only commands (`vercel inspect`, `gh api` GET, `curl`) freely. The human approves, in chat, before: any console or CLI command that creates, changes or deletes resources, DNS changes, production deploys, and anything that starts recurring cost. In AWS the human also does these steps, `terraform apply` included.
6. **Secrets**: never create, print or store secret values. Reference them by name (SSM parameter, Secrets Manager name, GitHub secret name, Vercel env name) and ask the human to set the value.

## Console steps (epics 13–14 and T-B.10)

The first setup is made by hand. For those tickets:
- write a numbered runbook in the ticket file with exact settings to choose, the checks after it, and the list for deleting;
- the human does the console steps, runs the checks and pastes the output;
- the agent compares the output with the plan, checks public addresses with `curl`, and records names and settings in `docs/architecture.md` (no secrets, no account number, so no ARNs).

## Terraform (epic 16 onward)

- Remote state in S3 with locking. One root per environment; shared modules.
- CI runs only what needs no account on every PR that touches `infra/`: `terraform fmt -check` and `terraform validate`.
- The human runs `terraform plan` and `terraform apply`. Put the summary of the plan in the PR, without the account number.
- Resources made by hand are deleted before Terraform builds them again (T-16.1), not imported: there is only demo data.
- Everything must be deletable with Terraform, so no `prevent_destroy` while we start and delete the system. The bucket with the state goes last. A system with real users would need the protection: say so in the learning note.

## CI/CD

- GitHub Actions to AWS through OIDC roles scoped to one repo, branch and environment, no long-lived access keys. The details are in T-13.2 and T-16.2 of the roadmap.
- Deploys run migrations as a separate, logged step before the new version takes traffic.
- Every deploy job prints the version (commit SHA) it deployed; `/api/health` returns it.

## After the change

- Verify with the human's read-only checks and a smoke test on the public address (health, sign in, load feed).
- Update `docs/architecture.md`, the runbook and the cost table.
- In AWS: save the proof, then the human deletes everything in the order of the [delete runbook](../../../docs/runbooks/aws-delete.md) and pastes its check. The ticket is done only when that check and the credits used are in it.
