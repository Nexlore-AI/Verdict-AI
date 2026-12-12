# Verdict: AI triage for security findings

Scanners (SAST, open-source dependency and secret scanners) flag thousands of
findings, and a large share are false positives. Developers then argue each
one with the AppSec team, one AV ID at a time. **Verdict's agent prepares each case
with evidence from the code. An AppSec engineer approves or disputes it in
minutes instead of an hour.**

The agent recommends; a human always decides.

## What the customer pays for (Stripe)

| Item | Price | Stripe |
|---|---|---|
| Platform | $99 / month | Recurring price |
| Each AV ID reviewed | $1.00, then $0.60 after 1,000, then $0.40 after 5,000 | Billing **meter** `av_reviewed` + graduated tiered price |
| Each fix verified | $0.50 | Billing **meter** `fix_verified` |

Trust rules, enforced in code:

1. **Never billed twice.** A finding is fingerprinted (rule + file + normalised
   code). If a later scan reports it under a new AV ID, it is not billed again.
2. **Pay only for verdicts that held up.** If the real outcome proves the agent
   wrong (the developer had to fix code the agent called safe), that review is
   refunded as a negative invoice line. A dispute alone refunds nothing.
   Disputing on one ticket and then following the agent on a re-scan of the same
   finding settles in the agent's favour, which closes that loophole.
3. **Safety policy.** No evidence, no "false positive". Confidence must be at least 75%.
   High and critical findings always go to a human. The agent never closes tickets.
4. **Server-side truth.** What the agent said is recorded on the server when it
   is billed. Disputes use that record, not the browser's claim.

Stripe features used: Checkout (subscription mode), Billing meters and meter
events, graduated tiered pricing, invoice items for refunds and reversals,
invoice preview, test clocks, and webhooks (signature verified, idempotent).
Managed Payments works too: each product carries a SaaS tax code.

## Run it locally (Mac)

```bash
npm install
cp .env.example .env.local     # then fill in the values (never commit this file)
npm run dev                    # http://localhost:3000
```

1. Open **http://localhost:3000/setup** and enter your `SETUP_TOKEN`. This
   creates the meters, products and prices in your Stripe sandbox (safe to run
   again).
2. Webhooks on localhost: install the Stripe CLI and run
   `stripe listen --forward-to localhost:3000/api/webhook`. Put the `whsec_...`
   it prints into `STRIPE_WEBHOOK_SECRET` and restart `npm run dev`.
   If you skip this, the console's "Webhook late? Check Stripe directly" button
   activates the account instead.
3. Open **http://localhost:3000**, sign up, and pay with card `4242 4242 4242 4242`
   (any future date, any CVC).

## Deploy (Vercel)

1. Push this folder to a GitHub repo and import it in Vercel.
2. Add the environment variables from `.env.example` in Vercel → Settings →
   Environment Variables (leave `STRIPE_WEBHOOK_SECRET` for step 4).
3. Deploy, then open `https://<your-app>/setup`. Keep the suggested webhook URL
   (`https://<your-app>/api/webhook`) and run it.
4. Copy the webhook signing secret it shows **once** into
   `STRIPE_WEBHOOK_SECRET` in Vercel, then redeploy.

## Environment variables

| Name | What |
|---|---|
| `STRIPE_SECRET_KEY` | Sandbox secret key, `sk_test_...` (the publishable key is not needed) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` from `/setup` (deployed) or `stripe listen` (local) |
| `GEMINI_API_KEY` | Google AI Studio key. Used through Gemini's OpenAI-compatible endpoint |
| `GEMINI_MODEL` | Optional, default `gemini-flash-lite-latest` (about 1 s per review) |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Optional alternative to Gemini |
| `SETUP_TOKEN` | Any password you choose; protects `/setup` |

With no AI key, or if the AI is down or rate-limited, reviews fall back to
pre-written analyses labelled **"Cached analysis (AI offline)"**, so the demo
never breaks.

## Code map

- `lib/ai.ts`: prompts, JSON schemas, and the safety policy (`applyPolicy`)
- `lib/stripe.ts`: catalog, fingerprints, and a small store on customer metadata (no database)
- `lib/disputes.ts`: outcome-based refunds and reversals
- `lib/data.ts`: demo tickets (sample code written for this demo; no real company code)
- `app/api/*`: setup, checkout, review, decision, resolve, verify-fix, webhook, billing, clock, sync
- `app/console`: the AppSec console; `app/setup`: the one-time setup page

Demo script and one-page summary: see `DEMO.md`.
