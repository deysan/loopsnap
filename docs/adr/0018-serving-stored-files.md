# 0018 — How browsers get the files of the S3 bucket

- Status: accepted (the human decided on 2027-01-02)
- Date: 2027-01-02
- Ticket: T-14.1

## Context
T-14.1 lets Loopsnap keep photos and loops in S3. A browser has to load them from somewhere. Today every address is `/api/uploads/<key>` on the web app's own domain, and the API serves the folder there without asking for a session.

The course makes the bucket public. The roadmap expected the same for T-14.3, as tech debt until CloudFront comes in T-16.4. ADR 0016 does not decide it. The human wants the files private where possible.

"Private" here means the **bucket**: nobody reads, lists or guesses anything at AWS. Whoever knows the random address of a photo in the app can still open it without signing in, as today.

## Options
### A. Private bucket, the API passes the files on — chosen
- Pros: "Block all public access" stays on. Same address as today, so no change in the web app, no CORS for "Download GIF", no image host in Next.js. Testable completely without AWS. T-16.4 changes only the address.
- Cons: every file that is not in a browser's cache goes S3 → API → CloudFront → Vercel → browser, and takes time and bandwidth of a small container.
- Cost: no new part; the traffic of a demo.

### B. Public bucket (course, roadmap of T-14.3)
- Pros: least code; the API does nothing for a picture.
- Cons: everybody can read at AWS, and a wrong policy can also allow listing. Needs CORS and an image host in Next.js. Has to be undone in T-16.4.
- Cost: no new part.

### C. Private bucket, signed addresses that expire
- Pros: private, and the API does not carry the files.
- Cons: each answer has another address for the same picture, so browsers and Next.js cannot cache it. A feed left open shows broken pictures after the time is over. Also needs CORS.
- Cost: no new part.

### D. CloudFront with Origin Access Control now
- Pros: what we want in the end.
- Cons: cannot be built or tested without an account. It is T-16.4.

## Decision
**A**. It is the only one that is private, keeps working addresses and can be proven on our own machine. The extra load does not matter for a demo that runs for hours.

## Consequences
- The bucket of T-14.3 is never public; its note about tech debt and its CORS step fall away.
- A download holds a connection from the API to S3 for as long as the browser reads, and needs no session. Serving has 200 connections of its own and ends a download after 3 minutes, so uploads and cleanups go on. Somebody who opens 200 slow downloads can still stop the pictures. Accepted for a demo; CloudFront takes this over in T-16.4.
- The API needs S3 to show pictures: when S3 fails, it answers 502 for them.
- Look at it again in T-16.4, or earlier when serving files slows the API down.
