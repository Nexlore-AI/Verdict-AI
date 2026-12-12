# Verdict: demo script and one-page summary

## One line

**Verdict's AI agent prepares each security-scanner finding as an evidence-backed
case, so AppSec signs off in minutes. Customers pay per finding reviewed, never
twice for the same finding, and never for a verdict that turned out wrong.**

Customer: AppSec teams at mid-size fintech and SaaS companies (US, UK, EU).
Task: triage scanner findings the developers say are false positives.
Unit they buy: **one AV ID reviewed** ($1.00, falling to $0.40 at volume), plus
$0.50 per fix verified and a $99 platform fee.

---

## 2-minute demo (practise it twice)

**Before you start:** sign up once with a fresh email and the 4242 card. Keep the
console open in one tab and the Stripe Dashboard (Sandbox → Billing → Meters) in
another.

1. **The problem (15 s).** "Every release goes through code, open-source and
   secret scanners. Each finding becomes an AV ID, the developer says 'false
   positive', and an AppSec engineer has to check every one by hand. I build AI
   agents for exactly this team at a large bank, so I've seen the queue."
2. **Sign up (10 s).** Landing page → company + email → Stripe Checkout → card
   4242. Back in the console the pill says *waiting*, then flips to **ACTIVE**,
   and the webhook log shows `checkout.session.completed`. *"That's Stripe's webhook
   unlocking the account."*
3. **Review a release (25 s).** Ticket JIRA-4812 → **Review all AV IDs with agent**.
   Five verdicts in about 6 seconds: 3 false positives with code evidence, 1 true
   positive with a fix and a draft ticket comment, and **AV-10423 sent to a human:
   the agent thinks it's a false positive, but policy never lets it say so on a
   high-severity finding.** The billing panel shows 5 reviews metered.
4. **Never billed twice (15 s).** Ticket JIRA-4877 is the next release's re-scan:
   new AV IDs, same code. Review → **"Not billed: same finding already billed as
   AV-10421."**
5. **Pay only for verdicts that held up (25 s).** On AV-10421 click
   **Dispute** and give a reason. *"Declining refunds nothing, or people would
   decline everything and use the agent's work anyway."* Then **Dev changed the
   code, finding gone**: the outcome proves the agent wrong, and a **-$1.00
   refund line** appears in the upcoming invoice.
6. **Verify the fix (10 s).** AV-10425 → Approve → **Verify fix with agent** →
   fixed, billed to the second meter.
7. **Month end (20 s).** **Jump to month end (test clock)**. Stripe closes the
   period and charges the card. The invoice shows platform $99 + AV IDs reviewed
   + fixes verified − refund, status **PAID**, and the webhook log shows
   `invoice.paid`.

**Close:** "Your code stays home: for banks the agent runs inside their network on
their own model, and only the usage count reaches Stripe."

If the AI is slow or rate-limited, the cards say **Cached analysis (AI
offline)** and the demo carries on. Say so honestly if asked.

---

## Questions judges will ask

- **Who pays when the agent is wrong?** The agent never decides; AppSec does,
  and stays accountable, as with any scanner today. We refund the review when
  the outcome proves the agent wrong, so you never pay for a bad verdict.
- **Can't the customer decline everything to avoid paying?** Declining alone
  refunds nothing. Only the real outcome (code changed, or closed unchanged)
  settles a dispute, tied to the finding's fingerprint across tickets. Declining
  on one ticket and following the agent on the re-scan settles in our favour.
  The verdict is recorded on our server at billing time, so the client can't
  rewrite it.
- **Will banks send you their code?** No. They run it self-hosted with their
  own model; only counts and hashed fingerprints go to Stripe. Fintechs and SaaS
  companies use the cloud version, which sees only the flagged snippet.
- **Why usage pricing?** Cost and value both scale with findings. Tiers reward
  volume, and the fingerprint rule makes the bill predictable across re-scans.

---

## How Stripe is used (for the submission form)

- **Checkout** in subscription mode with three prices on three products
  (platform, AV IDs reviewed, fixes verified)
- **Billing meters** `av_reviewed` and `fix_verified`; meter events carry an
  idempotent identifier (customer + finding fingerprint)
- **Graduated tiered pricing** on the AV review price
- **Invoice items** for outcome-based refunds (−$1.00) and refund reversals (+$1.00)
- **Invoice preview** for the live "upcoming invoice" panel
- **Test clocks**: every sign-up gets one, so the demo can jump to month end
- **Webhooks** (signature-verified, applied once per event):
  `checkout.session.completed` activates the account; `invoice.paid`,
  `invoice.payment_failed` and `customer.subscription.deleted` update status
- **Managed Payments compatible**: each product carries the SaaS tax code
  `txcd_10103001`, so Stripe can handle sales tax and VAT for buyers abroad

## What's real and what's simulated

Real: Stripe objects, meters, invoices and webhooks in the sandbox, and live
Gemini reviews. Simulated: the tickets and code are written for this demo (no
real company code), and the "what happened next" outcome is a button. In
production it comes from the next scan and the ticket system.
