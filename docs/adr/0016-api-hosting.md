# 0016 — Hosting of the API and the Motion worker

- Status: proposed (the human decides)
- Date: 2027-01-01
- Ticket: T-13.0

## Context
The backend is two processes of one package: the API, and the Motion worker, which needs ffmpeg 7.1 and up to 75 seconds to stop ([ADR 0012](0012-job-queue.md)). Both need PostgreSQL 18 ([ADR 0003](0003-primary-keys-uuidv7.md)). The web app goes to Vercel, which forwards `/api/*` over the internet, so the API needs a public address with HTTPS: the session cookie travels on that way.

- **Budget**: under $5 a month of new recurring cost (`docs/workflow.md`).
- **Later work**: Terraform, GitHub Actions with OIDC, staging and rollback (Epic 16), private media (T-16.4).
- **Out**: AWS App Runner, closed to new customers since 2026-04-30 (`docs/stack.md`).

Memory, measured on 2027-01-01 in the agent's sandbox (arm64, ffmpeg limited to 2 cores, 720 × 1280):

| Part | Memory |
|---|---|
| API after 300 health checks | 198 MiB |
| Worker, idle | 139 MiB |
| PostgreSQL, almost empty | 80 MiB |
| ffmpeg, highest of our recipes (MP4; "Parallax" 523) | 563 MiB |

Together about 1 GiB before the operating system. So 1 GB is too little for all of it on one machine, and 2 GB fits with little to spare.

## Options
Prices: us-east-1, from AWS's price list of today, 730 hours, without tax, one copy of everything. The sum of each is in [Cost](#cost).

### A. Elastic Beanstalk, one instance, with RDS (the course, lessons 084–088)
- Pros: same as the course; AWS keeps the platform up to date; RDS makes the backups.
- Cons: no load balancer, so no managed HTTPS: the certificate must live on the instance. The course gets HTTPS by moving to B. ffmpeg has to be installed by a deploy hook, or the Docker platform used.
- Worker: a second line in the `Procfile`. It shares the instance, so an API deploy restarts it as well. Not checked: how long Beanstalk waits for it to stop.
- Epic 16: possible in Terraform, but Beanstalk creates its own resources behind Terraform's back. OIDC works.
- Effort: medium. Most of it is Beanstalk's own way of doing things, which no other option reuses.
- A recruiter sees: a managed platform was used. An older tool, and little of the network is visible.

### B. Elastic Beanstalk behind a load balancer, with RDS (the course after lesson 093)
- As A, plus managed HTTPS and room for more instances.
- Cons: $24 a month more, for a load balancer and its two addresses, with one instance behind it.
- A recruiter sees: load balancer, target groups, certificates.

### C. ECS Express Mode on Fargate, with RDS
- Pros: runs our Docker images; comes with load balancer, HTTPS, its own address and scaling; no server to patch; rolling deploys and rollback.
- Cons: by far the most expensive. Express Mode is for web services: the worker has to be an ordinary Fargate service next to it. The default minimum is 1 task; whether 0 is allowed was not found. A custom domain may need changes to the load balancer that Express Mode manages (from a community answer, not from AWS documentation).
- Worker: best fit. Own size, own deploys. `stopTimeout` on Fargate is at most 120 seconds: enough for 75, but it caps the longer time that T-B.10 asks for.
- Epic 16: good fit. CloudFormation has a resource for Express Mode; whether Terraform has one was not confirmed. The plain ECS resources work in any case.
- Effort: highest at the start (images, roles, network), lowest later.
- A recruiter sees: what many companies run: containers, Fargate, task roles, a load balancer. The strongest signal of the four.

### D. One EC2 instance with Docker Compose (the cheaper option)
API, worker, PostgreSQL and a reverse proxy with automatic certificates (Caddy) on one `t4g.small` (2 vCPU, 2 GB, arm64). Files and database backups in S3, images in ECR, settings in Parameter Store, deploys by GitHub Actions through Systems Manager, no SSH.

- Pros: the cheapest that can run all month with an instance role; the same images move to C later; everything is visible and ours.
- Cons: one machine, so a deploy or a failure takes the app down for a short time. We patch the system and **we** are responsible for the database: nightly dump to S3, and a restore that was really tried. HTTPS needs a domain name from the first day. 2 GB is tight.
- Worker: good fit. ffmpeg comes with the image, `stop_grace_period` has no 120-second cap, and the worker restarts only when its image changes. It shares the CPU with the API: "Parallax" took 14 seconds of two cores here.
- Epic 16: good fit. Small Terraform (network, instance, role, bucket, alarms) and real OIDC. Staging is a second instance that runs only when needed.
- Effort: medium. Backups and patching replace the work on load balancer and RDS.
- A recruiter sees: Docker, IAM without stored keys, IaC, CI/CD, and a cost decision with numbers. Missing: high availability, a managed database, orchestration. The README must say that this was a choice.

**With RDS instead of our own PostgreSQL**: $31.86 a month. Managed backups, and lesson 087 as in the course.

**On Lightsail instead of EC2**: the 2 GB bundle with address and disk is $11.77 a month, about $6 less. But a Lightsail instance cannot take an IAM role, so access to S3 needs a stored key, which T-14.1 and T-16.4 want to avoid. Rejected.

### Cost
All month, in US dollars:

| | A. Beanstalk | B. Beanstalk + LB | C. ECS Express | D. One EC2 |
|---|---|---|---|---|
| API | 12.26 (`t4g.small`, with the worker) | 12.26 (the same) | 18.02 (0.5 vCPU, 1 GB) | 12.26 (`t4g.small`, with worker and database) |
| Worker with ffmpeg | on the instance | on the instance | 18.02 (0.5 vCPU, 1 GB) | on the instance |
| Disk, 20 GB | 1.60 | 1.60 | included | 1.60 |
| PostgreSQL (`db.t4g.micro`, 20 GB) | 13.98 | 13.98 | 13.98 | on the instance |
| Load balancer, little traffic | none | 17.01 | 17.01 | none |
| Public IPv4 addresses | 3.65 (1) | 10.95 (3) | 14.60 (4) | 3.65 (1) |
| S3 (5 GB) and images (2 GB) | 0.36 | 0.36 | 0.36 | 0.36 |
| Logs, alarms, traffic | 0 | 0 | 0 | 0 |
| **All month** | **31.86** | **56.17** | **81.99** | **17.88** |
| **One more day** | 1.04 | 1.84 | 2.68 | 0.58 |
| **5 days a month**, the rest removed | 5.54 | 9.54 | 13.78 | 3.24 |
| Days a month under $5 | 4 | 2 | 1 | 8 |
| **Paid while the credits last** | 0 | 0 | 0 | 0 |
| $100 of credits last | 3.1 months | 1.8 months | 1.2 months | 5.6 months |
| $200 of credits last | 6.3 months | 3.6 months | 2.4 months | 11.2 months |

The free plan ends after 6 months at the latest, also with credits left. See [New AWS accounts](#new-aws-accounts).

- **Every option breaks the budget when it runs all month** and no credits are left: D by 3.6 times, A by 6, B by 11, C by 16. Of the 5-day versions only D stays under $5.
- "The rest removed" means that Terraform deletes everything, and the data waits as a dump or snapshot, whose few cents are not in the table. Only stopping is not enough: the disk and a kept address still cost $5.25 a month in D, and RDS starts by itself again after 7 days.
- Zero for logs, alarms and traffic: 5 GB of logs, 10 alarms and 100 GB of traffic a month are free in every account.
- **Not included**: a domain name, its hosted zone in Route 53 ($0.50 a month), tax, the clips of fal, and Vercel. Vercel's Hobby plan is free and for "personal or non-commercial use" only.
- Possible surprises: a `t4g` instance bills extra CPU by default ($0.04 per vCPU-hour), so set it to `standard`. An x86 `t3.small` costs $2.92 more; A and B need it if Beanstalk does not take `t4g`, which was not confirmed. A worker on Fargate with 1 vCPU and 2 GB costs $18.02 more.
- **Frankfurt** (eu-central-1): A 36.55, B 64.15, C 93.33, D 19.94 a month.

## CodePipeline or GitHub Actions

| | CodePipeline + CodeBuild (course) | GitHub Actions + OIDC |
|---|---|---|
| Cost | About $0: first pipeline free, 100 build minutes a month free, then $0.005 a minute | $0: standard runners are free for public repositories |
| Effort | A second CI system, its roles, and AWS's access to the repo | One more workflow next to our CI, one role |
| Fit | Made for Beanstalk. For D it needs CodeDeploy as well | The same for all options; T-16.2 is then mostly done |
| Recruiter | Knows AWS's own tools | Common in job ads; no stored AWS keys; public logs of each deploy |
| Downside | Deploys cannot be seen from the public repo | The agent cannot push workflow files: the human pushes each change ([ADR 0007](0007-agent-github-identity.md)) |

## New AWS accounts
Since autumn 2026 there are two ways to sign up. **"Sign up for AWS (new)"** has no root user, allows IAM users only for programs, and offers a limited list of services and Regions. **"Sign up for AWS (advanced)"** is the classic account. T-13.0 asks for root MFA and an admin identity, so this project needs the second one.

- **Credits**: $100 at sign-up, and up to $100 more for trying services ($20 each) in the first 6 months. Only for people who never had an AWS account.
- **Free plan**: nothing can be billed. It ends after 6 months or when the credits are used up, whichever comes first. Then the account closes, and the app goes offline. AWS keeps the data for 90 days, and an upgrade in that time brings the account back; after that it is deleted.
- **Paid plan**: the remaining credits are used first, then the card is billed. The account does not close.
- **When the credits expire is not clear**: the Free Tier Terms say 12 months after the account was opened. The FAQ says 6 months in one place and 12 in another. Plan with 6, and read the real date in the console.
- **Joining AWS Organizations** moves the account to the paid plan at once, and by the Terms it can no longer use or earn these credits. An IAM Identity Center that manages access to the account needs an organization. So the runbook does without both.
- **On the free plan**: `t4g.small` and `db.t4g.micro` are allowed. Nothing was found that excludes load balancers or Fargate; not confirmed.

## Decision
**Proposed: D, one EC2 instance with Docker Compose and our own PostgreSQL, with GitHub Actions and OIDC.**

- It is the only option that can be online all the time during the free plan: $200 of credits pay for it longer than the 6 months, $100 for 5.6 months. A link that always works is worth more to a portfolio than a better platform that is switched off.
- After that it is the cheapest to keep ($17.88) or to run for some days ($3.24 for 5).
- The worker needs an image with ffmpeg in every case (T-B.10). The images, the OIDC role, S3 and Parameter Store all stay when we move to C.
- What it lacks compared with C can be shown without paying for it each month: run C for one or two days in Epic 16 (about $2.70 a day), record it, and remove it.

**When to choose another one**: C, if ECS on the CV matters more than a link that is always on, or if about $82 a month is fine. D with RDS, if a managed database is worth $14 a month. A, only for the closest match with the course.

## Consequences
If the human accepts D:

- T-13.1 becomes "EC2 instance with Docker Compose", and the Dockerfile of T-15.5 moves before it. T-13.2 becomes the deploy with GitHub Actions. T-13.3 becomes PostgreSQL on the instance with backups and a tried restore. Lessons 084–088 are still analyzed for their concepts.
- A domain name is needed before T-13.4, not only in T-14.2.
- `pnpm db:seed` needs another check for production: the one it has recognises a managed database by its roles (follow-up of T-12.1).
- PostgreSQL must not be reachable from outside, and its volume must survive a new instance.
- Measure memory again on the real instance. If 2 GB is not enough, the next size costs more than the numbers here, so the decision has to be looked at again.
- **Five months after the sign-up** the human decides: pay, run only on some days, or close.
- T-16.1 looks at this ADR again, as the roadmap says.
- `docs/stack.md` and `docs/technology-choices.md` are updated when the human has decided.

## Sources
All looked up on 2027-01-01.

**Opened**
- AWS price list, the official files behind the price pages, published 2027-01-01: [index](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json). Each price is in `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/<region>/index.csv`, for `AmazonEC2`, `AmazonRDS`, `AmazonECS`, `AWSELB`, `AmazonVPC`, `AmazonS3`, `AmazonECR`, `AmazonCloudWatch`, `AWSDataTransfer`, `AWSCodePipeline`, `CodeBuild` and `AmazonLightsail`. Without a Region: [Route 53](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRoute53/current/index.csv), [Budgets](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSBudgets/current/index.csv).
- [Vercel terms](https://vercel.com/legal/terms), [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

**Could not be opened.** The firewall of the agent's sandbox blocks `aws.amazon.com` and `docs.aws.amazon.com`. What this ADR says from these pages comes from a web search limited to AWS's own sites, which shows extracts. Read the first four before signing up:
- Plans and credits: [Free Tier FAQs](https://aws.amazon.com/free/free-tier-faqs/), [Free Tier Terms](https://aws.amazon.com/free/terms/), [Choosing a plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html), [Compare sign-up options](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html).
- [Earning credits](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans-activities.html), [EC2 on the Free Tier](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html), [RDS on the Free Tier](https://aws.amazon.com/rds/free/).
- ECS: [Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html), [what it creates](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-work.html), [`stopTimeout`](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html), [custom domain, community answer](https://www.repost.aws/questions/QU3X_R6T2YQ6CTT5ZJJxUvGA/how-to-configure-a-custom-domain-with-ecs-express-mode-in-cloudformation).
- Beanstalk: [environment types](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/using-features-managing-env-types.html), [HTTPS](https://aws.amazon.com/premiumsupport/knowledge-center/elastic-beanstalk-https-configuration/), [Procfile](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/platforms-linux-extend.build-proc.html).
- Others: [EC2 traffic and extra CPU](https://aws.amazon.com/ec2/pricing/on-demand/), [stopped EC2 instances](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/how-ec2-instance-stop-start-works.html), [stopped RDS instances](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_StopInstance.html), [PostgreSQL 18 on RDS](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html), [Lightsail and IAM](https://docs.aws.amazon.com/lightsail/latest/userguide/security_iam.html), [Systems Manager pricing](https://aws.amazon.com/systems-manager/pricing/).
