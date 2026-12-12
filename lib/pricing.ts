// One source of truth for Verdict's price list. Used by /setup (Stripe catalog),
// refunds (marginal tier price) and the UI (pricing table and calculator).

export const PLATFORM_CENTS = 9900;
export const FIX_CENTS = 50;

// Graduated tiers for each finding reviewed, per billing period.
export const REVIEW_TIERS: { upTo: number | null; cents: number }[] = [
  { upTo: 1000, cents: 100 },
  { upTo: 5000, cents: 60 },
  { upTo: null, cents: 40 },
];

/** Price in cents of the n-th finding reviewed in a period (n starts at 1). */
export function marginalReviewCents(n: number): number {
  for (const t of REVIEW_TIERS) if (t.upTo === null || n <= t.upTo) return t.cents;
  return REVIEW_TIERS[REVIEW_TIERS.length - 1].cents;
}

/** Total in cents for `count` findings reviewed in one period. */
export function reviewTotalCents(count: number): number {
  let total = 0;
  let prev = 0;
  for (const t of REVIEW_TIERS) {
    const cap = t.upTo ?? Infinity;
    const inTier = Math.max(0, Math.min(count, cap) - prev);
    total += inTier * t.cents;
    prev = cap;
    if (count <= cap) break;
  }
  return total;
}

export function monthlyTotalCents(findings: number, fixes: number): number {
  return PLATFORM_CENTS + reviewTotalCents(findings) + fixes * FIX_CENTS;
}

// Remediation SLA by severity, in days (a common enterprise baseline).
export const SLA_DAYS = { critical: 15, high: 30, medium: 90, low: 180 } as const;
