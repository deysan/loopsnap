# Settings of Loopsnap

Every setting of the API, the Motion worker and the migrations, and the one of the web app. What a value means and what is allowed is in [`src/config/env.ts`](src/config/env.ts) and [`src/config/database-settings.ts`](src/config/database-settings.ts); values for development are in [`.env.example`](../../.env.example).

`src/config/settings-list.test.ts` compares this list with the code, so a setting that is missing here, or only here, fails a test. Change both in the same commit.

- **Kind**: a `secret` lives in Secrets Manager in AWS, and only the human sets it. Never in Git, in a chat, in a log or in an image. Everything else is `plain` and may be read by anybody.
- **In production**: `required` means that the program does not start without it. `with s3` means: only when `STORAGE_TYPE` is `s3`.
- **Who sets it in AWS**: `human` in Secrets Manager; `task` in the ECS task definition, by hand in Epic 13 and with Terraform in Epic 16; `image` while the image is built.
- `required, API only` means: the API does not start without it, the worker does, and must not get it.
- API and worker check the same schema. So both need the required settings, also one that only the other uses.

## API, worker and migrations

| Setting | Programs | Kind | In production | Who sets it in AWS | What |
|---|---|---|---|---|---|
| `NODE_ENV` | API, worker, migrations | plain | optional | image | `production` in the images. Switches on the rules for production |
| `APP_VERSION` | API, worker | plain | optional | image | The commit, shown by `/api/health`. `unknown` without it |
| `DATABASE_URL` | API, worker, migrations | secret | required | human | Address of the database, with the password. Special characters in the password must be percent-encoded (`/` is `%2F`, `@` is `%40`). No `ssl…` parameters |
| `DATABASE_CA_FILE` | API, worker, migrations | plain | required | task | CA of the database: `/app/certs/rds-eu-central-1.pem` |
| `PORT` | API | plain | optional | task | Port of the API, 4000 by default |
| `BETTER_AUTH_SECRET` | API | secret | required | human | Signs the session cookies. A new one signs everybody out |
| `BETTER_AUTH_URL` | API | plain | required | task | Public https address of the API (CloudFront) |
| `PROXY_SECRET` | API, web | secret | required, API only | human, in AWS and on Vercel | The same value in both. Proves that a request comes from the web app, so the client IP in it counts. The worker does not get it |
| `PROXY_SECRET_PREVIOUS` | API | secret | optional | human | The old `PROXY_SECRET`, only while it is changed |
| `UI_URL` | API | plain | required | task | Public https address of the web app (Vercel) |
| `STORAGE_TYPE` | API, worker | plain | optional | task | `s3` in AWS; `local` by default, and then files are lost with the task |
| `AWS_S3_BUCKET` | API, worker | plain | with s3 | task | Name of the bucket. There is no setting for a key: the role of the task has the right |
| `AWS_S3_REGION` | API, worker | plain | with s3 | task | `eu-central-1` |
| `UPLOAD_DIR` | API, worker | plain | optional | image | Folder for `STORAGE_TYPE=local` |
| `ANIMATION_PROVIDER` | API, worker | plain | required | task | `real`: production refuses the mock |
| `ANIMATION_FAL_MODEL` | API, worker | plain | optional | task | Model of new loops at fal |
| `ANIMATION_TIME_LIMIT_SECONDS` | API, worker | plain | optional | task | How long a loop may take |
| `ANIMATION_DAILY_BUDGET_USD` | API, worker | plain | optional | task | What all loops of a day may cost. `0` until the worker runs (T-13.7) |
| `ANIMATION_FAL_ENABLED` | API, worker | plain | optional | task | `false` switches off the styles that cost money |
| `ANIMATION_DAILY_LOOPS_PER_USER` | API, worker | plain | optional | task | Loops of one user in a day |
| `ANIMATION_ATTEMPTS_PER_10_MINUTES` | API, worker | plain | optional | task | Attempts of one user in 10 minutes |
| `FAL_KEY` | API, worker | secret | required | human | Key of fal.ai. Costs money |
| `OPENAI_API_KEY` | API, worker | secret | required | human | Key of OpenAI, for the safety check |

## Web app

Next.js fixes `API_URL` while it builds, and a deployment on Vercel keeps the settings it was made with: after a change, also of `PROXY_SECRET` (above), build and deploy again. The web app starts without `PROXY_SECRET`, or with one of a wrong form, and then sends none: the API logs a warning. It sends the client IP only when `VERCEL` is `1`, which Vercel sets itself.

| Setting | Programs | Kind | In production | Who sets it | What |
|---|---|---|---|---|---|
| `API_URL` | web | plain | optional | human, on Vercel | Address of the API, without `/api`. Without it: `http://localhost:4000`, which is wrong on Vercel |

## Only for development

`docker-compose.yml` reads these for the local database. They do not exist in AWS.

| Setting | Programs | Kind | In production | Who sets it | What |
|---|---|---|---|---|---|
| `POSTGRES_USER` | compose | plain | never | `.env.example` | |
| `POSTGRES_PASSWORD` | compose | plain | never | `.env.example` | Public, and only for a database that nobody else can reach |
| `POSTGRES_DB` | compose | plain | never | `.env.example` | |
| `POSTGRES_PORT` | compose | plain | never | `.env.example` | Port on this machine |
