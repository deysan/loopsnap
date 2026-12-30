# Runbook: the live check of the fal adapter

For the human, or for an agent in a chat session after the human's yes. It sends **real, paid requests** through the fal adapter (T-B.3). No test, CI job or step of the ticket driver does this, and the script refuses there.

When: after the PR of T-B.3 is open and before it is merged. Again when a model or its price changes.

## What it costs
$0.50 at most, over all runs together: the script counts the highest price of every request before it sends it. One clip of each model counts $0.43 (expected bill: about $0.38).

| Clip | Expected | Counted |
|---|---|---|
| H3 Max Turbo, first | $0.12 | $0.16 |
| Omni Flash 1.2, second | $0.26 | $0.27 |

## Before
1. The account at fal has credit, and automatic top-up is off.
2. The key is in `~/.config/loopsnap-agent/fal-key`, readable only by you. Never paste it into a chat or a command line. This asks for it without showing it:
   ```bash
   mkdir -p ~/.config/loopsnap-agent
   (umask 077; read -rs key; printf '%s\n' "$key" > ~/.config/loopsnap-agent/fal-key)
   ```
   If the file was there before, run `chmod 600` on it.
3. In the sandbox, these hosts must be allowed: `queue.fal.run`, `api.fal.ai`, `v3.fal.media`, `v3b.fal.media`. This sends no key and costs nothing; a blocked host answers with a text about the network policy:
   ```bash
   for host in queue.fal.run api.fal.ai v3.fal.media v3b.fal.media; do echo "== $host"; curl -s "https://$host/" | head -c 200; echo; done
   ```
4. One photo, upright, of something that can move (water, steam, leaves), without real people: it goes to fal, and with Omni to Google.

## Run
In the repo. Without a command it shows the plan and what was counted so far, and sends nothing:

```bash
pnpm --filter backend motion:live-check
pnpm --filter backend motion:live-check h3 --photo ~/photo.jpg --spend
```

Watch the clip and compare its bill with the dashboard of fal. Then the second one:

```bash
pnpm --filter backend motion:live-check omni --photo ~/photo.jpg --spend
```

The clips and the ledger are in `~/loopsnap-live-check/`.

**Passed** means for both: the command ends without an error, the clip shows the photo and moves, and the dashboard shows the same bill. Write time, size and bill of both into `docs/tickets/T-B.3.md`.

## When something goes wrong

| Message | What to do |
|---|---|
| `the answer to request … was lost`, `got no answer` | It is never sent again, because it may be running. Look for it in the dashboard of fal. The human decides how to go on |
| `no result in 15 minutes`, `is not finished` | `pnpm --filter backend motion:live-check resume` asks for the result again, without a new request. Also for a request that failed and whose bill did not arrive: it stays open until fal says what it billed |
| `fal refused the request` | It is not counted. Repair the cause (credit, key, photo) and start the same command again |
| `the price list of fal does not say …` | Nothing was sent. The price has changed: update `fal-models.ts` and the prices in ADR 0011 first |
| `the bill is over the highest price`, `did not say what it billed`, `the bill of request … is unknown` | Nothing more can be sent, also after a request that made no clip. Compare with the dashboard: the reserved price in `fal-models.ts` may be too low |
| `over $0.5000` | The limit. Only the human can raise it, in `ledger.ts`, through a PR |
| `….lock exists` | Another run is at work. If its process is gone, look at the ledger first, then delete the lock file |
| `the ledger … is damaged`, `the ledger is gone` | Compare with the dashboard of fal. Do not start with an empty ledger: it forgets what was spent |

Do not edit the ledger to get another try. Its rules are the only thing between a mistake and a second bill.
