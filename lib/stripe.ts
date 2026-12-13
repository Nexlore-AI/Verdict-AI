import Stripe from "stripe";
import crypto from "crypto";
import { PLATFORM_CENTS, REVIEW_CENTS } from "./pricing";

let _stripe: Stripe | null = null;

export function stripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    // STRIPE_MOCK_URL is only for local testing against stripe-mock.
    const mock = process.env.STRIPE_MOCK_URL ? new URL(process.env.STRIPE_MOCK_URL) : null;
    _stripe = mock
      ? new Stripe(key, {
          host: mock.hostname,
          port: Number(mock.port || 80),
          protocol: mock.protocol.replace(":", "") as "http" | "https",
        })
      : process.env.HTTPS_PROXY || process.env.https_proxy
        ? // Behind a proxy: use fetch, which honours NODE_USE_ENV_PROXY=1.
          new Stripe(key, { httpClient: Stripe.createFetchHttpClient() })
        : new Stripe(key);
  }
  return _stripe;
}

// ---- Catalog: what Verdict sells -------------------------------------------

export const METERS = {
  // Event names are permanent in Stripe; the unit shown to customers is "finding reviewed".
  avReviewed: { event_name: "av_reviewed", display_name: "Findings reviewed" },
  fixVerified: { event_name: "fix_verified", display_name: "Fixes verified" },
} as const;

export const LOOKUP = {
  platform: "verdict_platform_enterprise_monthly",
  avReview: "verdict_finding_review_flat",
  fixVerify: "verdict_fix_verify",
} as const;

// Lookup keys of the earlier self-serve plan ($99 a month, graduated review tiers).
// Subscriptions made before the switch keep those prices.
export const LEGACY_LOOKUP = {
  platform: "verdict_platform_monthly",
  avReview: "verdict_av_review",
} as const;

export type Catalog = {
  platformPrice: string;
  avReviewPrice: string;
  fixVerifyPrice: string;
  legacyAvReviewPrice?: string;
};

let _catalog: Catalog | null = null;
let _catalogLoading: Promise<Catalog> | null = null;

// "Software as a service, business use". Every product carries it, and every invoice item
// needs it too: subscriptions made by Checkout here run on Managed Payments (Stripe as
// merchant of record), which rejects invoice items without an eligible tax code or product.
export const SAAS_TAX_CODE = "txcd_10103001";

const productOf = (p: Stripe.Price) => (typeof p.product === "string" ? p.product : p.product.id);
const taxBehavior = (p: Stripe.Price) =>
  p.tax_behavior && p.tax_behavior !== "unspecified" ? { tax_behavior: p.tax_behavior } : {};

export async function getCatalog(): Promise<Catalog> {
  if (_catalog) return _catalog;
  // One load per server process, however many requests ask at once.
  _catalogLoading ??= loadCatalog().finally(() => { _catalogLoading = null; });
  return _catalogLoading;
}

async function loadCatalog(): Promise<Catalog> {
  const s = stripe();
  const prices = await s.prices.list({
    lookup_keys: [LOOKUP.platform, LOOKUP.avReview, LOOKUP.fixVerify, LEGACY_LOOKUP.platform, LEGACY_LOOKUP.avReview],
    active: true,
    limit: 10,
  });
  const find = (k: string) => prices.data.find((p) => p.lookup_key === k);
  let platformPrice = find(LOOKUP.platform)?.id;
  let avReviewPrice = find(LOOKUP.avReview)?.id;
  const fixVerifyPrice = find(LOOKUP.fixVerify)?.id;
  const legacyPlatform = find(LEGACY_LOOKUP.platform);
  const legacyReview = find(LEGACY_LOOKUP.avReview);
  if (process.env.STRIPE_MOCK_URL && prices.data[0]) {
    // stripe-mock keeps no state, so lookup keys never match there.
    const id = prices.data[0].id;
    _catalog = { platformPrice: id, avReviewPrice: id, fixVerifyPrice: id };
    return _catalog;
  }
  // Move to enterprise pricing on the products and meter that already exist: new prices
  // only, so usage history and older subscriptions stay as they are. The idempotency keys
  // make every server instance that does this at the same moment get the same price.
  if (!platformPrice && legacyPlatform) {
    platformPrice = (
      await s.prices.create({
        product: productOf(legacyPlatform),
        currency: "usd",
        unit_amount: PLATFORM_CENTS,
        recurring: { interval: "month" },
        nickname: "Enterprise platform fee",
        lookup_key: LOOKUP.platform,
        transfer_lookup_key: true,
        ...taxBehavior(legacyPlatform),
      }, { idempotencyKey: `verdict-enterprise-platform-${legacyPlatform.id}` })
    ).id;
  }
  if (!avReviewPrice && legacyReview?.recurring?.meter) {
    avReviewPrice = (
      await s.prices.create({
        product: productOf(legacyReview),
        currency: "usd",
        unit_amount: REVIEW_CENTS,
        recurring: { interval: "month", usage_type: "metered", meter: legacyReview.recurring.meter },
        nickname: "Finding reviewed",
        lookup_key: LOOKUP.avReview,
        transfer_lookup_key: true,
        ...taxBehavior(legacyReview),
      }, { idempotencyKey: `verdict-finding-review-flat-${legacyReview.id}` })
    ).id;
  }
  if (!platformPrice || !avReviewPrice || !fixVerifyPrice) {
    throw new Error(
      "Stripe catalog not set up yet. Open /setup once to create the meters and prices."
    );
  }
  if (platformPrice !== find(LOOKUP.platform)?.id || avReviewPrice !== find(LOOKUP.avReview)?.id) {
    // Created just now. If another request did the same at the same moment, the lookup key
    // went to whichever price was created last: read it back so every request agrees.
    const settled = await s.prices.list({ lookup_keys: [LOOKUP.platform, LOOKUP.avReview], active: true, limit: 10 });
    platformPrice = settled.data.find((p) => p.lookup_key === LOOKUP.platform)?.id ?? platformPrice;
    avReviewPrice = settled.data.find((p) => p.lookup_key === LOOKUP.avReview)?.id ?? avReviewPrice;
  }
  _catalog = { platformPrice, avReviewPrice, fixVerifyPrice, legacyAvReviewPrice: legacyReview?.id };
  return _catalog;
}

// ---- Fingerprints: the same finding is never billed twice ------------------

export function fingerprint(ruleId: string, file: string, code: string): string {
  const normalized = code.replace(/\s+/g, " ").trim();
  return crypto
    .createHash("sha256")
    .update(`${ruleId}|${file}|${normalized}`)
    .digest("hex")
    .slice(0, 12);
}

// Small key/value store on the Stripe customer's metadata, so the demo needs
// no separate database. Lists are kept as comma-separated chunks of <=480 chars.
const CHUNKS = 8;

export function readList(meta: Stripe.Metadata, prefix: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < CHUNKS; i++) {
    const v = meta[`${prefix}${i}`];
    if (v) out.push(...v.split(",").filter(Boolean));
  }
  return out;
}

export function writeList(prefix: string, items: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  let chunk = 0;
  let current: string[] = [];
  for (const item of items) {
    const next = [...current, item].join(",");
    if (next.length > 480) {
      out[`${prefix}${chunk}`] = current.join(",");
      chunk++;
      current = [item];
    } else {
      current.push(item);
    }
  }
  // Always write the last chunk, even when empty: an empty string deletes the
  // key in Stripe, which is how an emptied list gets cleared.
  out[`${prefix}${chunk}`] = current.join(",");
  for (let i = chunk + 1; i < CHUNKS; i++) out[`${prefix}${i}`] = "";
  if (chunk >= CHUNKS) throw new Error("metadata store full");
  return out;
}

// What the agent said about a finding, recorded on the server when it was billed.
// Billed-list entries look like "fingerprint:FINDING_ID:F" (F = false positive,
// T = true positive, H = needs a human). Decisions use this record, never the browser's word.
export type AgentVerdict = "false_positive" | "true_positive" | "needs_human";
const CODE: Record<AgentVerdict, string> = { false_positive: "F", true_positive: "T", needs_human: "H" };
export const verdictCode = (v: AgentVerdict) => CODE[v];
export function recordedVerdict(meta: Stripe.Metadata, fp: string) {
  const entry = readList(meta, "b").find((e) => e.startsWith(fp + ":"));
  if (!entry) return null;
  const [, findingId, code] = entry.split(":");
  const verdict = (Object.keys(CODE) as AgentVerdict[]).find((k) => CODE[k] === code) ?? null;
  return { findingId, verdict };
}

// AppSec decisions, recorded on the server for the audit trail.
// Entries look like "FINDING_ID:CODE:unixSeconds"; the latest one per finding wins.
export type DecisionAction =
  | "approve" | "dispute" | "request_evidence" | "decide_fp" | "decide_tp" | "accept_risk" | "resolved";
const DCODE: Record<DecisionAction, string> = {
  approve: "A", dispute: "D", request_evidence: "E", decide_fp: "F", decide_tp: "T", accept_risk: "R", resolved: "X",
};
export type DecisionRecord = { findingId: string; action: DecisionAction; at: number };

export function readDecisions(meta: Stripe.Metadata): DecisionRecord[] {
  return readList(meta, "h").flatMap((e) => {
    const [findingId, code, at] = e.split(":");
    const action = (Object.keys(DCODE) as DecisionAction[]).find((k) => DCODE[k] === code);
    return action ? [{ findingId, action, at: Number(at) || 0 }] : [];
  });
}

export function recordDecision(meta: Stripe.Metadata, findingId: string, action: DecisionAction) {
  const rest = readList(meta, "h").filter((e) => !e.startsWith(findingId + ":"));
  return writeList("h", [...rest, `${findingId}:${DCODE[action]}:${Math.floor(Date.now() / 1000)}`]);
}

export type WebhookLogEntry = { t: string; at: number; d: string };

export function readLog(meta: Stripe.Metadata): WebhookLogEntry[] {
  try {
    return JSON.parse(meta.wh_log || "[]");
  } catch {
    return [];
  }
}

export function appendLog(meta: Stripe.Metadata, entry: WebhookLogEntry): string {
  let log = [entry, ...readLog(meta)];
  let s = JSON.stringify(log);
  while (s.length > 490 && log.length > 1) {
    log = log.slice(0, -1);
    s = JSON.stringify(log);
  }
  return s;
}

export async function getCustomer(id: string): Promise<Stripe.Customer> {
  const c = await stripe().customers.retrieve(id);
  if ((c as Stripe.DeletedCustomer).deleted) throw new Error("customer deleted");
  return c as Stripe.Customer;
}

export async function activeSubscription(customerId: string) {
  const subs = await stripe().subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 3,
  });
  return (
    subs.data.find((s) => ["active", "trialing", "past_due"].includes(s.status)) ||
    subs.data[0] ||
    null
  );
}
