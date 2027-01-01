# Technology choices: what we did not use, and why

Well-known tools that we looked at and deliberately left out, with the price we pay for that. The reasons come from the linked documents. Smaller choices are in [`docs/adr/`](adr/), all versions in [`docs/stack.md`](stack.md).

**Built** means that the code uses it today. **Decided, not built** means that no code exists yet.

| What we needed | What we use | Well-known alternative | Why not here | The downside of our choice | What would change our mind | Source |
|---|---|---|---|---|---|---|
| A queue for the jobs that turn a photo into a loop | **pg-boss** on our PostgreSQL. _Built_ | **BullMQ with Redis** | Redis would be one more service to pay for, secure and monitor. With pg-boss the loop and its job are saved in one transaction, so neither exists without the other. Our load is small: the budget of $1 a day pays for about 3 loops of the default AI model | The queue puts its load on the main database and keeps its own tables there, next to our migrations | Many more jobs per second, or a second reason to run Redis | [ADR 0012](adr/0012-job-queue.md) |
| A place to run the API and the worker | **ECS on Fargate** with RDS. _Decided, not built_ | **Elastic Beanstalk** | It hides the network, the load balancer and the roles, which this project wants to show. The worker needs its own image with ffmpeg and its own size | More than twice the price per hour ($0.12 instead of $0.05), and more parts to set up and delete. So it runs only while we work on it, and there is no permanent link | An app that has to stay online on a small budget: then one EC2 instance with Docker Compose, about $20 a month | [ADR 0016](adr/0016-api-hosting.md) |
| Deploys of the backend to AWS | **GitHub Actions** with short-lived OIDC credentials. _CI is built; the deploy is decided, not built_ | **AWS CodePipeline and CodeBuild** | GitHub Actions already runs our CI, its logs are public, and it is more common in job ads, which counts for a portfolio project | Our AI agent may not change workflow files, so a human has to push every such change | No condition written down | [ADR 0016](adr/0016-api-hosting.md), [ADR 0007](adr/0007-agent-github-identity.md) |
| Accessible dialogs, menus and tabs under shadcn/ui | **Base UI**. _Built_ | **Radix** | Base UI is shadcn's default since July 2026, so new components and docs target it first | Fewer examples by others; code written for Radix (`asChild`) has to be translated | Base UI stops releasing, or shadcn changes its default again | [ADR 0001](adr/0001-shadcn-base-library.md) |
| Unit and integration tests | **Vitest**. _Built_ | **Jest** | Vitest is the default of NestJS 12 for new ESM projects, and our backend is one. It runs NestJS dependency injection in tests without an extra compiler plugin | That relies on how Vite 8 compiles decorators; the fallback is one more plugin | No condition written down | [Stack, Unit tests](stack.md), [ADR 0002](adr/0002-backend-module-system.md) |
| A type checker | **TypeScript 6**. _Built_ | **TypeScript 7**, the new compiler in Go | It has no compiler API until 7.1, and the Nest CLI needs one. Our lint tools do not support it yet either | We do without a compiler that is about 10 times faster | TypeScript 7.1 with the compiler API, and lint tools that support it | [Stack, TypeScript](stack.md) |
| An AI model that animates a photo | **Gemini Omni Flash through fal.ai**. _The adapter is built; users cannot reach it before T-B.7_ | **The Gemini API directly from Google** | One fal account and one adapter also give us the fallback model, MiniMax H3. Google would be a second account, bill and adapter. We did not try the direct way | By list prices, Google directly would be roughly 14 % cheaper. When fal is down, both models are | A price difference that is worth a second account | [ADR 0011](adr/0011-motion-video-provider.md) |
| Calls to fal.ai | **Plain `fetch`** in our own adapter. _Built_ | **fal's own client library** | It repeats requests by itself, and every request for a clip costs money. Our adapter sends each one once | We write and test the handling of requests and errors ourselves | No condition written down | [Stack, Video for Motion](stack.md) |
| A program that runs AI agents through a ticket, step by step | **Our own script around `claude -p`**. _Built_ | **Claude Agent SDK** | It starts the same program, would be a second version to pin, and its callbacks would be a second set of rules next to our guard hook | We read a text protocol that can change with every version of the CLI, so our checks have to run again after an upgrade | A step that needs a server in the background, or tickets that run at the same time | [ADR 0010](adr/0010-ticket-driver.md) |

**What we did not compare.** Drizzle, tRPC and Better Auth came with the course that this project follows, and we kept them. We did not compare them with Prisma, GraphQL or Auth.js.

## Not decided yet

- **Plain ECS or ECS Express Mode** for the API ([ADR 0016](adr/0016-api-hosting.md)): Express Mode makes the load balancer and HTTPS by itself; plain ECS shows how they work, and is recommended for that reason.
- **Uploads** (T-16.4): files go through our API today; uploads from the browser straight to S3 are compared later.

## Keeping this table true

An ADR that rejects a well-known tool adds or updates its row here in the same PR ([`docs/workflow.md`, ADRs](workflow.md#adrs)). Only reasons that a linked document supports. Say so when something was not tried, and name the downside.
