# 0014 — Safety check and age rule for Motion

- Status: accepted (the human decided on 2026-12-31)
- Date: 2026-12-31
- Ticket: T-B.8, T-B.11

## Context
A loop with a fal style sends the user's photo and prompt to fal and Google ([ADR 0011](0011-motion-video-provider.md)) and costs about $0.26. Both companies forbid certain content, and Google also has a rule on age. So something has to look at the photo and the prompt before we send and pay, and the consent of the user has to name everybody who gets the photo.

Ordinary posts are not checked by the app. "Slow zoom" and "Parallax" run on our own machine, so with them the photo stays with us.

## Options
### A. OpenAI Moderation API (`omni-moderation-latest`)
Checked in OpenAI's documentation on 2026-12-31: the [guide](https://developers.openai.com/api/docs/guides/moderation), the [model page](https://developers.openai.com/api/docs/models/omni-moderation-latest) and [data controls](https://developers.openai.com/api/docs/guides/your-data).
- Pros: one request checks photo and prompt. For `/v1/moderations` the documentation says: no training on the data, no retention for abuse monitoring, no stored state. Images up to 20 MB. The lowest account level has 250 requests a minute and 5,000 a day, far more than we need.
- Cons: one more company gets the photo, so the consent must name it, and one more key is needed. It has gaps, see below.
- Cost: free.

### B. Google Vision SafeSearch
- Pros: a known service for photos. Google gets the photo of a fal style anyway.
- Cons: photos only, so the prompt would need a second check; a cloud account with billing.
- Cost: the first 1,000 photos a month are free, then $1.50 per 1,000. This comes from a web search on 2026-12-31 that quotes Google's [price page](https://cloud.google.com/vision/pricing); the page itself could not be opened from the sandbox.

### C. A model on our own server
- Pros: the photo goes to nobody else for the check.
- Cons: the free models that a short search found mostly look for nudity only, not violence or self-harm, and do not read a prompt (none was tried). We would run, update and judge the model ourselves.
- Cost: no price per photo, but more memory and computing time on the server.

## Decision
1. **A checks the photo and the prompt before every loop with a fal style.** If it refuses or cannot be reached, no loop is made and nothing is paid.
2. **"Slow zoom" and "Parallax" are not checked and need no consent.** The photo stays with us, and ordinary posts are not checked either.
3. **The consent names fal, Google and OpenAI**, so everybody is asked again. It also has the line "I have the right to use the photos I animate, and the people in them agree." The line belongs to "Agree" and is not a second checkbox. The checkbox "I am 18 or older" stays.
4. **A user can take the consent back** in a part "Motion" in the settings of their own profile, with a confirmation. Afterwards the fal styles ask again. Loops that are being made, wait or are shared stay. The page says that photos already sent cannot be called back.
5. **The whole app is for people who are 18 or older.** Sign-up gets a checkbox "I am 18 or older", not ticked, and the API refuses a sign-up without it (T-B.11, before real users). Existing accounts need no confirmation later, because there are no real users yet.
6. **The limit of 10 attempts in 10 minutes counts requests for every style**, also the free ones. An attempt is a request that passed all the earlier reasons for a refusal. It still counts when the check refuses it or is down.

## The first real check (2027-01-01)
The human tried it in the app with the real OpenAI and fal. A violent prompt with a harmless photo was refused, only the prompt was blamed, and no loop of the day was used. A harmless request became a loop. Taking the consent back worked, and the next fal style asked again. A refused photo, a check that is down, the database row and the exact bill were not checked. Details: `docs/runbooks/motion-safety.md`.

## Known gaps
- **Photos**: the check looks for sexual content, violence and self-harm. It knows sexual content with minors, hate, harassment and illicit content only in text. For a photo alone these get the score 0, which means "not checked", not "harmless".
- **Suspected child abuse material must not be sent to it**; OpenAI's guide says so. Our app cannot recognize such a photo before it sends it. OpenAI has a separate model for this, only for approved organizations.
- **Retention**: the page on data controls says that images sent to some endpoints are scanned for such material, and that a flagged image is kept for a review by people. Its list does not name `/v1/moderations`, so we do not know whether this also holds there.
- **Age**: the [Gemini API terms](https://ai.google.dev/gemini-api/terms) forbid apps that are directed at people under 18 or likely to be used by them. A checkbox lowers the risk. **Nobody has confirmed that it is enough for Google.** Anybody can tick it.
- **The people in a photo**: the line in the consent is a promise of the user. Nothing checks it.

## Consequences
- The check is a call to another service, so it runs outside the transaction with the locks ([ADR 0013](0013-motion-limits-in-postgresql.md)), and an attempt has to be stored in a way that a refusal does not roll back.
- Tests and CI use a fake check. A real check needs a key, which only the human creates and stores.
- When OpenAI is down, the fal styles stop, and "Slow zoom" and "Parallax" go on.
- Look again before real users get Motion, when OpenAI changes the price, the data rules or the categories for photos, and when Google or fal changes its rules on age.
