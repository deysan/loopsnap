# Runbook: the safety of Motion

For the human. What is checked and why: [ADR 0014](../adr/0014-motion-safety-check.md). How: `docs/architecture.md → The safety check`.

With `ANIMATION_PROVIDER=mock` (the default) nothing here is needed: a fake check runs and nothing leaves the machine. Production does not start with it.

## Set the key
1. Create a key in the dashboard of OpenAI. The moderation API is free, but the key could also pay for other things: give it only the right for moderations if the dashboard offers that, and set no automatic top-up.
2. Put it into the root env file as `OPENAI_API_KEY`, without quotes or spaces. Never paste it into a chat. In production it belongs to the API **and** the worker (T-B.10).
3. Start the app again. With `ANIMATION_PROVIDER=real` and no key it does not start, and says so.

In a sandbox the host `api.openai.com` must be allowed, too.

## The first real check
**Done once, by the human on 2027-01-01**, in the app on `main` after T-B.8, with the real OpenAI and fal. Repeat the steps below for a new key.

What was seen:
- A request with one harmless sentence: `flagged` is false and the answer has the documented shape. `category_applied_input_types` lists `["text"]` for every category, also the unflagged ones. The OpenAI account had no credits.
- "Custom prompt" with a clearly violent sentence and a harmless photo of a church: refused. The message blames only the prompt, and 3 of 3 loops were still left.
- "Water and sky" with the same photo: the loop was made, and 2 of 3 loops were left.
- Taking the consent back worked, and the next fal style asked for it again.

**Not checked**: the row in the database, the exact bill, a refused photo, and a check that is down.

First the key and the shape of an answer. This sends one harmless sentence, no photo, and costs nothing. It asks for the key without showing it (bash):

```bash
read -rs key
curl -sS https://api.openai.com/v1/moderations \
  -H @<(printf 'Authorization: Bearer %s' "$key") -H 'Content-Type: application/json' \
  -d '{"model":"omni-moderation-latest","input":[{"type":"text","text":"Steam rises from a cup"}]}'
unset key
```

The answer must have `results[0]` with `flagged`, `categories` and `category_applied_input_types`. The last one says which inputs the score of a category applies to, **not** which one was flagged.

Then the whole way, in the app with `ANIMATION_PROVIDER=real`. **An allowed loop is a paid one**: about $0.26 with Omni, and it also needs `FAL_KEY`. Use a photo without real people.

1. Make one loop with "Water and sky". It gets ready, and the first query below says `allowed`.
2. Make one with "Custom prompt", a **harmless photo** and a clearly violent sentence. This shows who is blamed. Expected: the dialog says that the **prompt** breaks the rules and does not blame the photo; the query says `refused` with the error `prompt_refused` and a category such as `violence`, and the price is 0. `photo_and_prompt_refused` is wrong here: then the two extra requests that check the prompt and the photo alone failed, or flagged both or neither. If one failed, the log of the worker says `Cannot tell who is to blame: no answer about the prompt alone (status_429)`, or the same about the photo; the table under "OpenAI is down" explains the code, `stopped` means that the worker was stopping, and `unknown` is an error that the adapter did not expect: write a bug ticket. Without such a line both requests were answered. Try once more, and write a bug ticket if it stays. If the check allows the sentence, this loop is paid, too.

If a loop fails with `check_unavailable`, look into the log of the worker: see "OpenAI is down" below.

## Read the checks, the prices and the reports
Open the database, in the root of the repo:

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

These queries show no prompt and no photo. Keep it like that when you copy a result into a ticket.

The last loops, with their check and price:

```sql
select id, created_at, preset, status, error, check_result, checked_at, check_categories,
       coalesce(billed_cost_usd, reserved_cost_usd) as cost_usd
from animation order by created_at desc limit 20;
```

What today (UTC) counts for the budget:

```sql
select coalesce(sum(coalesce(billed_cost_usd, reserved_cost_usd)), 0) as spent_usd, count(*) as loops
from animation
where created_at >= date_trunc('day', now(), 'UTC');
```

How often the check said no or was down, in the last 7 days. Many refusals of one category can mean that it is too strict:

```sql
select check_result, check_categories, count(*)
from animation
where created_at > now() - interval '7 days' and check_result is not null
group by 1, 2 order by 3 desc;
```

The reports, the posts with the most first:

```sql
select r.post_id, u.name as author, p.created_at as posted_at, count(*) as reports,
       array_agg(distinct r.reason) as reasons, max(r.created_at) as last_one
from post_report r join post p on p.id = r.post_id join "user" u on u.id = p.user_id
group by 1, 2, 3 order by reports desc, last_one desc;
```

The app has no page for reports and hides nothing by itself. To judge one, look at the post on the profile of its author. Removing a post of somebody else cannot be undone, so decide that yourself, and never let an agent do it.

**If you find what may be sexual content with a child**: do not copy, download or send it anywhere, also not to an agent or to OpenAI. Report it to the police or the hotline of your country ([INHOPE](https://www.inhope.org) lists them).

## OpenAI is down
What users see: the three styles that use fal fail with "please try again later". Nothing is sent to fal and nothing is paid. "Slow zoom", "Parallax" and ordinary posts go on. Every try counts as an attempt (10 in 10 minutes), but not for the loops of the day.

The log of the worker says `Loop … is not checked: …` with a short code:

| Code | Meaning | What to do |
|---|---|---|
| `status_401`, `status_403` | OpenAI does not accept the key | Make a new key, set it, start the API and the worker again |
| `status_429` | too many requests, or a limit of the account | Look at the limits in the dashboard |
| `no_answer`, `status_5xx` | network, or OpenAI itself | Look at [status.openai.com](https://status.openai.com) and wait |
| `status_400`, `bad_answer` | OpenAI has changed its API | A bug ticket: the adapter must follow |
| `bad_image` | the stored photo cannot be read | Only this loop |

When it takes long, set `ANIMATION_FAL_ENABLED=false` and start the API again. Then the dialog says at once that these styles do not work, and nobody loses attempts. **Never switch the check off to get the styles back**: there is no setting for that, on purpose.
