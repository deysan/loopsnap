# 0016 — Hosting of the API and the Motion worker

- Status: accepted (the human decided on 2027-01-01)
- Date: 2027-01-01
- Ticket: T-13.0

## Context
The backend is two processes of one package: the API, and the Motion worker, which needs ffmpeg 7.1 and up to 75 seconds to stop ([ADR 0012](0012-job-queue.md)). Both need PostgreSQL, 18 or newer ([ADR 0003](0003-primary-keys-uuidv7.md)). The web app goes to Vercel, which forwards `/api/*` over the internet, so the API needs HTTPS: the session cookie travels on that way.

**The goal decides here.** The human wants to learn and to show as many relevant services as possible. The app does not have to stay online, and no real money may be spent. The first version of this ADR looked for the cheapest way to stay online and proposed option D.

Memory, measured on 2027-01-01 in the agent's sandbox (arm64, ffmpeg limited to 2 cores, 720 × 1280): API 198 MiB, idle worker 139 MiB, almost empty PostgreSQL 80 MiB, ffmpeg at most 563 MiB. So 1 GB is enough for the API, and for the worker with little to spare.

## Decision
1. **ECS on Fargate** for the API and the Motion worker, both as **plain ECS services**, with **RDS for PostgreSQL**. ECS Express Mode runs only for one hour, as a comparison (T-13.7).
2. **Start it, check it, record it, delete it.** It runs only while we work on it, on the credits of AWS's free plan, with $0 of real money and without an upgrade. When the plan ends, the account may close.
3. **Region**: Frankfurt (`eu-central-1`).
4. **No domain of our own.** HTTPS comes from an address that AWS provides ([below](#https-without-a-domain)).
5. **Deploys**: GitHub Actions with OIDC, not CodePipeline.
6. **The first setup is made by hand** in the console with a runbook, to learn it. Epic 16 builds the same with Terraform.
7. **The agent gets no access to AWS.** The human runs the read-only checks and pastes the output without the account number.
8. **Beanstalk and CodePipeline are not built.** The learning notes of lessons 084 to 086 compare them with our choice.

Reasons: ECS brings the most that can be learned and shown: containers, a registry, a network, a load balancer, task roles, secrets, logs, scaling. Its price was the argument against it, and that is gone when it runs for days and not for months: $100 of credits pay for about 800 hours.

### Plain ECS, not Express Mode
There was a choice only for the API: Express Mode is for services that answer HTTP, so the worker needs a plain service anyway.

| | Plain ECS service | ECS Express Mode |
|---|---|---|
| What we make ourselves | Network, security groups, load balancer, target group, listener, task definition, service, scaling | Image, two roles, a few settings; AWS makes the rest |
| What it teaches | How the parts work together, and where to look when a target is unhealthy | How a platform on top of ECS works. The parts can be seen, but somebody else chose them |
| HTTPS without a domain | With CloudFront in front: one more service to set up and to learn | Included: `https://<service>.ecs.eu-central-1.on.aws` with a certificate |
| Deploys | Rolling, with automatic rollback; other kinds can be set up | Canary, and that cannot be changed |
| Load balancer | Ours to change | Its settings on the service cannot be changed |
| Terraform | Every part is a resource of its own: much code that shows what it does | One resource, `aws_ecs_express_gateway_service`: little code |
| Deleting | In the right order, by hand; later with Terraform | Deletes most of its parts itself; the logs stay |
| Per hour | $0.120 | $0.130: the public load balancer has at least two addresses more |
| Needs care | More steps, so more mistakes | Stops a container after 30 seconds unless the task definition says otherwise |

**Chosen: plain ECS.** The goal is to learn and to show, and Express Mode hides what we want to learn. It would save time only once. In T-13.7 it runs next to our service for an hour, which costs less than $0.10 and gives an honest comparison.

### HTTPS without a domain
The HTTPS listener of a load balancer needs a certificate for a domain that we control, and the load balancer's own address is not ours. The ways around it:

- **CloudFront in front of the load balancer** (**chosen**). Every distribution has an address `https://<id>.cloudfront.net` with a certificate. With a *VPC origin* the load balancer stays private: it has no public address, and only CloudFront reaches it. Available in Frankfurt. The first 1 TB and 10 million requests a month are free. Two things to get right: caching must be off for the API, and the part from CloudFront to the load balancer is plain HTTP inside AWS's private network.
- **The address of Express Mode**: only with Express Mode, which we did not choose.
- **A certificate that we sign ourselves**: Vercel would have to trust it. Rejected.

The browser only ever sees the address of the web app on Vercel. **That does not protect the address of the API**: it is public, and anybody who finds it can go around Vercel. So the API must recognise requests from Vercel by a secret header before it believes what they say about the user's IP (T-13.6). The address of the API changes when it is made again, so each time `API_URL` has to be set on Vercel and the web app built again.

## Options
All month, one copy of everything, without tax, Frankfurt:

| | Hour | Day | Month | 5 days a month |
|---|---|---|---|---|
| A. Beanstalk, one instance, RDS | $0.050 | $1.19 | $36.55 | $6.32 |
| B. Beanstalk, load balancer, RDS | $0.087 | $2.10 | $64.15 | $10.85 |
| **C. ECS on Fargate, RDS** (plain) | **$0.120** | **$2.87** | **$87.25** | **$14.34** |
| C. The same with Express Mode, not chosen | $0.130 | $3.11 | $94.55 | $15.54 |
| D. One EC2 instance, Docker Compose | $0.027 | $0.64 | $19.94 | $3.59 |

The last two columns of A, B and D include $0.37 a month for files and images. C includes four secrets ($1.60 a month) instead; its files and images are [below](#what-is-still-charged-after-deleting).

### A. Elastic Beanstalk, one instance, with RDS (the course, lessons 084–088)
- Pros: same as the course; AWS keeps the platform up to date, also for Node.js 26; RDS makes the backups.
- Cons: no load balancer, so the certificate must live on the instance. ffmpeg needs a deploy hook or the Docker platform. Most of what one learns is Beanstalk's own way.
- Worker: a second line in the `Procfile`, on the same instance, so an API deploy restarts it as well.

### B. Elastic Beanstalk behind a load balancer, with RDS (the course after lesson 093)
- Pros: as A, plus managed HTTPS and room for more instances.
- Cons: needs a domain for the certificate. The network stays hidden.

### C. ECS on Fargate, with RDS — chosen
- Pros: runs our Docker images; the worker has its own size and its own deploys; no server to patch; good fit with Terraform; common in companies.
- Cons: the most expensive per hour; most parts to set up and to delete. A container on Fargate gets at most 120 seconds to stop. That is enough for the 75 of the worker, but caps the longer time that a follow-up of T-B.6 asks for.

### D. One EC2 instance with Docker Compose
- Pros: the cheapest that could stay online all the time.
- Cons: we run the database and the backups ourselves, on one machine, and learn few services. It was the proposal while the app had to stay online, and it still is the way to go if that changes.

Also looked at: **Lightsail** instead of EC2 in D ($11.77 a month in us-east-1), rejected because an instance there cannot take an IAM role. **App Runner** is closed to new customers.

## CodePipeline or GitHub Actions

| | CodePipeline + CodeBuild (course) | GitHub Actions + OIDC — chosen |
|---|---|---|
| Cost | About $0: first pipeline free, 100 build minutes a month free | $0: standard runners are free for public repositories |
| Effort | A second CI system, its roles, and AWS's access to the repo | One more workflow next to our CI, one role |
| Recruiter | Knows AWS's own tools | Common in job ads; no stored AWS keys; public logs of each deploy |
| Downside | Deploys cannot be seen from the public repo | The agent cannot push workflow files: the human pushes each change ([ADR 0007](0007-agent-github-identity.md)) |

## Cost of the chosen option
Frankfurt, price list of 2027-01-01. Fargate on x86, 0.5 vCPU and 1 GB for each of the two.

| Part | Hour | Day | Month |
|---|---|---|---|
| API on Fargate | $0.0284 | $0.68 | $20.72 |
| Worker on Fargate | $0.0284 | $0.68 | $20.72 |
| RDS `db.t4g.micro` | $0.0190 | $0.46 | $13.87 |
| RDS disk, 20 GB | $0.0038 | $0.09 | $2.74 |
| Load balancer, little traffic | $0.0278 | $0.67 | $20.29 |
| Public IPv4, one for each task | $0.0100 | $0.24 | $7.30 |
| Four secrets | $0.0022 | $0.05 | $1.60 |
| **Plain ECS** | **$0.1195** | **$2.87** | **$87.25** |
| Two more addresses with Express Mode | $0.0100 | $0.24 | $7.30 |
| **Express Mode** | **$0.1295** | **$3.11** | **$94.55** |

- **A working day of 8 hours costs about $1.** $100 of credits pay for 836 hours (35 days and nights), $200 for twice as much.
- arm64 images make it about 10 % cheaper: $2.60 a day. T-15.5 decides.
- The tasks get public addresses, so that they reach ECR, fal and OpenAI. Their security groups let in only the load balancer, and nobody at all for the worker. A NAT gateway instead would cost $0.052 an hour, almost as much as both tasks together.
- Short runs are not charged by the second everywhere: a load balancer counts every started hour, RDS at least 10 minutes, Fargate at least 1 minute.
- The public load balancer of Express Mode has an address in every zone that it uses. With all three zones of Frankfurt it is $3.23 a day.
- Not included: the clips of fal, whose budget is separate, and Vercel, whose Hobby plan is free and for "personal or non-commercial use" only.

### What is still charged after deleting

| What stays | Price | If we keep it |
|---|---|---|
| Database snapshot | $0.103 per GB and month | $0.21 a month for 2 GB. Its real size is known after the first one |
| Images in ECR | $0.10 per GB and month | $0.20 for 2 GB |
| Files in S3 | $0.0245 per GB and month | $0.12 for 5 GB |
| Logs in CloudWatch | $0.0324 per GB and month above 5 GB | $0 |
| Public addresses | $0.005 an hour each | $0: those of tasks and load balancers go with them. Only a reserved (Elastic) IP stays, and we use none |
| Secrets | $0.40 a month each | $0 from the moment when they are marked for deletion |
| CloudFront distribution | by traffic | $0 |
| **Together** | | **about $0.50 a month, or $0 when these are deleted, too** |

What really costs is a forgotten part: a load balancer $0.65 a day, the database $0.55, a task $0.80 with its address. Automated backups of RDS stay, too, if that is chosen while deleting. The [runbook for deleting](../runbooks/aws-delete.md) has the order and the check.

## The free plan
Read on AWS's pages on 2027-01-01.

- **It allows all that we need.** AWS's list marks ECS, ECR, Elastic Load Balancing, RDS, S3, Secrets Manager and CloudWatch as "Available on both plans", and also CloudFront, Certificate Manager, VPC, KMS, CloudTrail, Systems Manager and Budgets. **Fargate has no entry of its own**: it is a part of ECS, and nothing was found that excludes it. RDS only as `db.t3.micro` or `db.t4g.micro`.
- **One contradiction to check right after the sign-up: PostgreSQL 18 on these two sizes.** AWS's table of instance classes lists them only up to version 17. It may be out of date: it says the same of most classes, and a search showed an article that reports 18.7 on `db.t4g.micro`, which could not be opened. One free command settles it ([runbook, step 6](../runbooks/aws-account.md#6-check-what-the-plan-allows)). If 18 is not offered, we take 17 and create a function `uuidv7()` before the migrations. Tried on PostgreSQL 17.12: all 13 migrations pass with it and fail without it. The tests were not run on 17.
- **Credits**: $100 at sign-up, and $20 for each activity, up to $100 more. There are seven activities: EC2, RDS, Lambda, Budgets, Bedrock, DynamoDB, Amplify. They count in the first 6 months.
- **When credits expire**: AWS contradicts itself. The Terms say 12 months. The FAQ says 6 months in one place and 12 in others. It makes no difference for us, because the plan ends first.
- **The end**: after 6 months, or when the credits are used up. It cannot be extended. The account is closed, and everything in it is deleted 90 days later. Nothing is billed unless we upgrade.
- **Only for people who never had an AWS account.**
- **Not for sensitive data**, say the Terms. So only demo data, and no real users.
- **Joining AWS Organizations** upgrades to the paid plan at once. So no Organizations, and no IAM Identity Center that needs it.
- **Sign-up**: "Sign up for AWS (advanced)". The new, short sign-up has no root user and **chooses the Region itself**, so Frankfurt would not be certain. The advanced one asks for a payment method, also on the free plan.

## Consequences
- The 6 months start at the sign-up, so everything that works without an account comes first. The roadmap has the order; **T-13.6 is the last ticket before the sign-up**.
- Every ticket that creates something in AWS has a list for deleting it and ends with the check that nothing is left.
- There is no permanent production URL. What stays for the portfolio is the proof: screenshots, a video, a diagram, logs of the deploys, the Terraform code (T-16.5).
- No custom domain: T-14.2 builds nothing, its lessons are compared in a learning note.
- `pnpm db:seed` refuses a managed database on purpose, but the demo needs its data there. T-13.6 adds a switch that allows it for the demo environment only.
- No AWS role may be usable from a pull request, because the agent writes those. Deploys run only from `main` and after the human's approval.
- Look at this ADR again if the app is to stay online or gets real users: then D, or C with a real budget.

## Sources
Looked up and opened on 2027-01-01, unless it says otherwise.

- **Prices**: AWS price list ([index](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json)). Each price is in `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/eu-central-1/index.csv`, for `AmazonEC2`, `AmazonRDS`, `AmazonECS`, `AWSELB`, `AmazonVPC`, `AmazonS3`, `AmazonECR`, `AmazonCloudWatch`, `AWSSecretsManager`, `AWSDataTransfer`, `AWSCodePipeline`, `CodeBuild` and `AmazonLightsail`.
- **How it is charged**: [Fargate](https://aws.amazon.com/fargate/pricing/), [load balancer](https://aws.amazon.com/elasticloadbalancing/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/), [RDS](https://aws.amazon.com/rds/postgresql/pricing/), [deleting an RDS instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_DeleteInstance.html), [stopping one](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_StopInstance.html), [deleting a secret](https://docs.aws.amazon.com/secretsmanager/latest/userguide/manage_delete-secret.html).
- **Free plan**: [Free Tier](https://aws.amazon.com/free/), with the list of services that the page loads from [AWS's directory](https://aws.amazon.com/api/dirs/items/search?item.directoryId=acquisition-cards-interactive-free-tier-products-v2&item.locale=en_US&size=100); [FAQs](https://aws.amazon.com/free/free-tier-faqs/); [Terms](https://aws.amazon.com/free/terms/); [Choosing a plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html); [Earning credits](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans-activities.html); [Compare sign-up options](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html); [Sign up (advanced)](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html); [RDS](https://aws.amazon.com/rds/free/).
- **RDS versions**: [instance classes](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.DBInstanceClass.Support.html), [PostgreSQL releases](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html). Seen only in a search, 403 when opened: [article about 18.7](https://dev.classmethod.jp/en/articles/rds-postgresql-18-7-minor-versions-cve-eol/).
- **ECS**: [Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html), [what it creates](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-work.html), [its address](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-getting-started.html), [`stopTimeout`](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html), [deleting a service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/delete-service-v2.html), [the Terraform resource of Express Mode](https://github.com/hashicorp/terraform-provider-aws/blob/main/website/docs/r/ecs_express_gateway_service.html.markdown).
- **HTTPS**: [certificates of a load balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/https-listener-certificates.html), [CloudFront VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html).
- **Beanstalk**: [environment types](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/using-features-managing-env-types.html), [Procfile](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/platforms-linux-extend.build-proc.html), [platforms](https://docs.aws.amazon.com/elasticbeanstalk/latest/platforms/platforms-supported.html). Not opened (403): [HTTPS on one instance](https://aws.amazon.com/premiumsupport/knowledge-center/elastic-beanstalk-https-configuration/).
- **Others**: [Vercel terms](https://vercel.com/legal/terms), [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions). Lightsail and IAM roles: seen only in a search.
