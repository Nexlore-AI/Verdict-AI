import type { AiVerdict, Finding, FixCheck, VerdictKind } from "@/lib/data";
import type { CheckedEvidence, InjectionHit, PolicyCheck, ReviewMeta } from "@/lib/ai";

export type Review = {
  findingId: string;
  fingerprint: string;
  ai: AiVerdict;
  evidence: CheckedEvidence[];
  injection: InjectionHit[];
  meta: ReviewMeta;
  policy: { final: VerdictKind; notes: string[]; checks: PolicyCheck[] };
  source: "live" | "offline";
  aiError?: string;
  billing: { billed: boolean; reason: string; firstSeenAs?: string };
};

export type DecisionAction =
  | "approve" | "dispute" | "request_evidence" | "decide_fp" | "decide_tp" | "accept_risk" | "resolved";

export type LocalDecision = {
  action: DecisionAction;
  message: string;
  reason?: string;
  expiresAt?: number;
  at: number;
};

export type Fix = {
  check: FixCheck;
  source: "live" | "offline";
  aiError?: string;
  billing: { billed: boolean; reason: string };
};

export type Settlement = {
  money: "refunded" | "charge_stands" | "refund_reversed";
  cents: number;
  message: string;
  findingId: string;
};

export type Saved = {
  reviews: Record<string, Review>;
  decisions: Record<string, LocalDecision>;
  fixes: Record<string, Fix>;
  settlements: Record<string, Settlement>;
};

export type Billing = {
  customer: { id: string; name: string | null; email: string | null };
  status: string;
  webhookLog: { t: string; at: number; d: string }[];
  disputes: { fingerprint: string; findingId: string; agentSaid: string }[];
  refunded: { fingerprint: string; cents: number }[];
  reviewed: { fingerprint: string; findingId: string; verdict: VerdictKind }[];
  fixesVerified: string[];
  decisions: { findingId: string; action: DecisionAction; at: number }[];
  subscription: { status: string; current_period_start: number | null; current_period_end: number | null } | null;
  clock: { frozen_time: number; status: string } | null;
  catalog: { platformPrice: string; avReviewPrice: string; fixVerifyPrice: string; legacyAvReviewPrice?: string } | null;
  upcoming: {
    total: number;
    period_end: number | null;
    lines: { description: string; amount: number; quantity: number | null; price: string | null }[];
  } | null;
  upcomingError: string | null;
  invoices: {
    id: string;
    number: string | null;
    status: string | null;
    total: number;
    created: number;
    url: string | null | undefined;
    lines?: { description: string; amount: number; quantity?: number | null; price?: string | null }[];
  }[];
};

export type Tone = "green" | "red" | "amber" | "blue" | "violet" | "grey";
export type Status = { label: string; tone: Tone };

export type CardProps = {
  finding: Finding;
  review?: Review;
  serverVerdict?: VerdictKind;
  decision?: { action: DecisionAction; at: number };
  local?: LocalDecision;
  fix?: Fix;
  fixVerified: boolean;
  settlement?: Settlement;
  disputeOpen: boolean;
  status: Status;
  active: boolean;
  busy: Record<string, boolean>;
  onReview: () => void;
  onDecide: (action: DecisionAction, reason?: string) => void;
  onResolveOutcome: (o: "code_fixed" | "accepted_fp") => void;
  onVerify: () => void;
};
