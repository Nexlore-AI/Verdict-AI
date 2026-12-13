// One source of truth for Verdict's price list. Used by the Stripe catalog, refunds and
// the UI (pricing table, calculator and ROI sections).

// Enterprise pricing, sized for large banks: a platform fee plus a flat price per finding
// reviewed on the existing av_reviewed meter, and a small price per fix verified.
export const PLATFORM_CENTS = 1_000_000; // $10,000 a month
export const REVIEW_CENTS = 500; // $5 per finding reviewed
export const FIX_CENTS = 50; // $0.50 per fix verified

// The earlier self-serve plan: $99 a month and graduated review tiers. Workspaces that
// subscribed before the change keep those prices in Stripe, so their refunds use these.
export const LEGACY_REVIEW_TIERS: { upTo: number | null; cents: number }[] = [
  { upTo: 1000, cents: 100 },
  { upTo: 5000, cents: 60 },
  { upTo: null, cents: 40 },
];

/** Price in cents of the n-th finding reviewed in a period on the legacy tiered price. */
export function legacyMarginalReviewCents(n: number): number {
  for (const t of LEGACY_REVIEW_TIERS) if (t.upTo === null || n <= t.upTo) return t.cents;
  return LEGACY_REVIEW_TIERS[LEGACY_REVIEW_TIERS.length - 1].cents;
}

export function reviewTotalCents(count: number): number {
  return count * REVIEW_CENTS;
}

export function monthlyTotalCents(findings: number, fixes: number): number {
  return PLATFORM_CENTS + reviewTotalCents(findings) + fixes * FIX_CENTS;
}

// Assumptions behind every time and dollar estimate (labelled wherever they are shown).
export const MANUAL_MIN = 45; // AppSec minutes to triage one disputed finding by hand
export const PREPARED_MIN = 5; // minutes to approve a case Verdict has prepared
export const HOURLY_USD = 100; // loaded cost of an AppSec engineer hour
export const HOURS_PER_ENGINEER_MONTH = 160;

/** AppSec hours and dollars saved for a number of findings reviewed. */
export function impact(findings: number) {
  const hours = (findings * (MANUAL_MIN - PREPARED_MIN)) / 60;
  return { hours, usd: hours * HOURLY_USD };
}

// Remediation SLA by severity, in days (a common enterprise baseline).
export const SLA_DAYS = { critical: 15, high: 30, medium: 90, low: 180 } as const;
