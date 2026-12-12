"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { TICKETS, type AV, type AiVerdict, type FixCheck, type VerdictKind } from "@/lib/data";

type Review = {
  avId: string;
  fingerprint: string;
  ai: AiVerdict;
  policy: { final: VerdictKind; notes: string[] };
  source: "live" | "offline";
  aiError?: string;
  billing: { billed: boolean; reason: string };
};
type Decision = { status: "approved" | "disputed"; message: string; reason?: string };
type Fix = { check: FixCheck; source: "live" | "offline"; billing: { billed: boolean; reason: string } };
type Settlement = { money: "refunded" | "charge_stands" | "refund_reversed"; message: string };

type Saved = {
  reviews: Record<string, Review>;
  decisions: Record<string, Decision>;
  fixes: Record<string, Fix>;
  settlements: Record<string, Settlement>;
  resolved: Record<string, boolean>;
};

type Billing = {
  customer: { id: string; name: string | null; email: string | null };
  status: string;
  webhookLog: { t: string; at: number; d: string }[];
  disputes: { fingerprint: string; avId: string; agentSaid: string }[];
  subscription: { status: string; current_period_start: number | null; current_period_end: number | null } | null;
  clock: { frozen_time: number; status: string } | null;
  upcoming: { total: number; lines: { description: string; amount: number; quantity: number | null }[] } | null;
  upcomingError: string | null;
  invoices: { id: string; number: string | null; status: string | null; total: number; created: number; url: string | null | undefined; lines?: { description: string; amount: number }[] }[];
};

const empty: Saved = { reviews: {}, decisions: {}, fixes: {}, settlements: {}, resolved: {} };
const money = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
const date = (t?: number | null) =>
  t ? new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "-";
const time = (t: number) => new Date(t * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const VERDICT_LABEL: Record<VerdictKind, string> = {
  false_positive: "Recommend: false positive (OK to merge)",
  true_positive: "Recommend: true positive (remediate)",
  needs_human: "Needs an AppSec decision",
};
const VERDICT_CLASS: Record<VerdictKind, string> = { false_positive: "fp", true_positive: "tp", needs_human: "nh" };

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export default function Console() {
  const [customer, setCustomer] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved>(empty);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [ticketId, setTicketId] = useState(TICKETS[0].id);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [waitedLong, setWaitedLong] = useState(false);

  // Who is this? (customer id comes back from Stripe Checkout's success URL)
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("customer");
    const id = fromUrl || localStorage.getItem("verdict:customer");
    if (id) {
      localStorage.setItem("verdict:customer", id);
      setCustomer(id);
      const raw = localStorage.getItem(`verdict:${id}`);
      if (raw) setSaved({ ...empty, ...JSON.parse(raw) });
    }
    const t = setTimeout(() => setWaitedLong(true), 20000);
    return () => clearTimeout(t);
  }, []);

  const persist = useCallback(
    (fn: (s: Saved) => Saved) => {
      setSaved((prev) => {
        const next = fn(prev);
        if (customer) localStorage.setItem(`verdict:${customer}`, JSON.stringify(next));
        return next;
      });
    },
    [customer]
  );

  const refreshBilling = useCallback(async () => {
    if (!customer) return;
    try {
      const res = await fetch(`/api/billing?customer=${customer}`);
      const data = await res.json();
      if (res.ok) setBilling(data);
      else setError(data.error);
    } catch {
      /* keep last state */
    }
  }, [customer]);

  useEffect(() => {
    refreshBilling();
    const fast = billing?.status !== "active" || billing?.clock?.status === "advancing";
    const id = setInterval(refreshBilling, fast ? 3000 : 8000);
    return () => clearInterval(id);
  }, [refreshBilling, billing?.status, billing?.clock?.status]);

  const ticket = TICKETS.find((t) => t.id === ticketId)!;
  const active = billing?.status === "active";

  async function run(key: string, fn: () => Promise<void>) {
    setBusy((b) => ({ ...b, [key]: true }));
    setError("");
    try {
      await fn();
      await refreshBilling();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  }

  const review = (av: AV) =>
    run(`review:${av.id}`, async () => {
      const r = await post<Review>("/api/review", { customer, avId: av.id });
      persist((s) => ({ ...s, reviews: { ...s.reviews, [av.id]: r } }));
    });

  const reviewAll = () =>
    run(`all:${ticket.id}`, async () => {
      for (const av of ticket.avs) {
        if (saved.reviews[av.id]) continue;
        const r = await post<Review>("/api/review", { customer, avId: av.id });
        persist((s) => ({ ...s, reviews: { ...s.reviews, [av.id]: r } }));
      }
    });

  const decide = (av: AV, action: "approve" | "dispute", reason?: string) =>
    run(`decide:${av.id}`, async () => {
      const res = await post<{ message?: string; status: "approved" | "disputed"; linkedDispute?: Settlement & { avId: string } }>(
        "/api/decision",
        { customer, avId: av.id, action, reason, reviewer: "AppSec engineer" }
      );
      persist((s) => {
        const next = {
          ...s,
          decisions: {
            ...s.decisions,
            [av.id]: { status: res.status, message: action === "approve" && reason ? `${reason}.` : res.message || "", reason },
          },
        };
        if (res.linkedDispute) {
          next.settlements = { ...s.settlements, [res.linkedDispute.avId]: res.linkedDispute };
          next.decisions[av.id].message = `Approved. Linked dispute on ${res.linkedDispute.avId} settled: ${res.linkedDispute.message}`;
        }
        return next;
      });
    });

  const resolve = (av: AV, outcome: "code_fixed" | "accepted_fp") =>
    run(`resolve:${av.id}`, async () => {
      const r = saved.reviews[av.id];
      const res = await post<{ settlement: Settlement }>("/api/resolve", { customer, fingerprint: r.fingerprint, outcome });
      persist((s) => ({ ...s, settlements: { ...s.settlements, [av.id]: res.settlement } }));
    });

  const verify = (av: AV) =>
    run(`fix:${av.id}`, async () => {
      const res = await post<Fix>("/api/verify-fix", { customer, avId: av.id });
      persist((s) => ({ ...s, fixes: { ...s.fixes, [av.id]: res } }));
    });

  const advance = () => run("clock", async () => { await post("/api/clock", { customer }); });
  const sync = () => run("sync", async () => { await post("/api/sync", { customer }); });

  const counts = useMemo(() => {
    const reviews = Object.values(saved.reviews);
    return {
      billed: reviews.filter((r) => r.billing.billed).length,
      free: reviews.filter((r) => !r.billing.billed).length,
      fixes: Object.values(saved.fixes).filter((f) => f.billing.billed).length,
    };
  }, [saved]);

  if (!customer) {
    return (
      <main className="landing">
        <div className="logo">Ver<span>dict</span></div>
        <p>No workspace yet. <a href="/">Subscribe first</a>, then you will land back here.</p>
      </main>
    );
  }

  return (
    <>
      <header className="topbar">
        <div className="logo">Ver<span>dict</span></div>
        <span className="muted">AppSec console</span>
        <span className="demo-pill">HACKATHON / SANDBOX</span>
        <div className="spacer" />
        {billing && <span className="muted small">{billing.customer.name} · {billing.customer.email}</span>}
        <StatusPill status={billing?.status} />
        {billing?.clock && (
          <span className="pill grey" title="Stripe test clock time for this customer">
            {billing.clock.status === "advancing" ? "Clock moving..." : `Clock: ${date(billing.clock.frozen_time)}`}
          </span>
        )}
      </header>

      {billing && billing.status !== "active" && (
        <div className={`banner ${billing.status === "past_due" ? "red" : "amber"}`}>
          {billing.status === "past_due"
            ? "Payment failed (from Stripe's invoice.payment_failed webhook). New reviews are paused."
            : "Waiting for Stripe's checkout.session.completed webhook to unlock this workspace..."}
          {waitedLong && billing.status === "pending" && (
            <> <button className="btn small" onClick={sync} disabled={busy.sync}>Webhook late? Check Stripe directly</button></>
          )}
        </div>
      )}
      {error && <div className="banner red">{error}</div>}

      <div className="layout">
        {/* Tickets */}
        <aside className="panel">
          <h2>Tickets</h2>
          {TICKETS.map((t) => {
            const done = t.avs.filter((a) => saved.reviews[a.id]).length;
            return (
              <button key={t.id} className={`ticket-btn ${t.id === ticketId ? "active" : ""}`} onClick={() => setTicketId(t.id)}>
                <div className="row"><strong>{t.id}</strong><span className="spacer" /><span className="small muted">{done}/{t.avs.length}</span></div>
                <div>{t.app}</div>
                <div className="small muted">{t.release} · {t.avs.length} AV IDs</div>
              </button>
            );
          })}
          <p className="small muted">Demo data: sample services written for this demo. No real company code.</p>
        </aside>

        {/* Ticket detail */}
        <section>
          <div className="panel" style={{ marginBottom: 14 }}>
            <div className="row">
              <div>
                <h2 style={{ marginBottom: 2 }}>{ticket.id}</h2>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{ticket.app} · {ticket.release}</div>
                <div className="muted small">The dev team says these AV IDs are false positives. AppSec decides.</div>
                {ticket.note && <div className="small" style={{ marginTop: 6 }}><span className="pill amber">Re-scan</span> {ticket.note}</div>}
              </div>
              <div className="spacer" />
              <button className="btn primary" onClick={reviewAll} disabled={!active || busy[`all:${ticket.id}`]}>
                {busy[`all:${ticket.id}`] ? "Agent reviewing..." : "Review all AV IDs with agent"}
              </button>
            </div>
          </div>

          {ticket.avs.map((av) => (
            <AvCard
              key={av.id}
              av={av}
              review={saved.reviews[av.id]}
              decision={saved.decisions[av.id]}
              fix={saved.fixes[av.id]}
              settlement={saved.settlements[av.id]}
              resolved={!!saved.resolved[av.id]}
              disputedOpen={!!billing?.disputes.some((d) => d.avId === av.id)}
              active={active}
              busy={busy}
              onReview={() => review(av)}
              onDecide={(action, reason) => decide(av, action, reason)}
              onResolve={(o) => resolve(av, o)}
              onVerify={() => verify(av)}
              onResolved={() => persist((s) => ({ ...s, resolved: { ...s.resolved, [av.id]: true } }))}
            />
          ))}
        </section>

        {/* Billing */}
        <aside className="panel">
          <h2>Billing (live from Stripe)</h2>
          <div className="small">
            Plan: $99/month + $1.00 per AV ID reviewed (tiered) + $0.50 per fix verified
          </div>
          <div className="row small" style={{ marginTop: 8 }}>
            <span className="chip billed">{counts.billed} AV reviews billed</span>
            <span className="chip free">{counts.free} re-scans not billed</span>
            <span className="chip billed">{counts.fixes} fixes billed</span>
          </div>

          <div className="section">
            <div className="row">
              <strong>Upcoming invoice</strong>
              <span className="spacer" />
              <span className="small muted">
                {billing?.subscription ? `${date(billing.subscription.current_period_start)} to ${date(billing.subscription.current_period_end)}` : ""}
              </span>
            </div>
            {billing?.upcoming ? (
              <>
                <table className="lines">
                  <tbody>
                    {billing.upcoming.lines.map((l, i) => (
                      <tr key={i}><td>{l.description}</td><td className="amt">{money(l.amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <div className="total"><span>Total so far</span><span>{money(billing.upcoming.total)}</span></div>
                <p className="small muted">Usage reaches Stripe within a few seconds to a minute.</p>
              </>
            ) : (
              <p className="small muted">{billing?.clock?.status === "advancing" ? "Stripe is closing the month..." : billing?.upcomingError || "Loading..."}</p>
            )}
            <button className="btn" style={{ marginTop: 8, width: "100%", justifyContent: "center" }} onClick={advance}
              disabled={!active || busy.clock || billing?.clock?.status === "advancing"}>
              Jump to month end (test clock)
            </button>
            <p className="small muted">Stripe closes the period, invoices the meters and charges the saved card. The webhook then logs it below.</p>
          </div>

          <div className="section">
            <strong>Invoices</strong>
            <table className="lines">
              <tbody>
                {billing?.invoices.map((i, n) => (
                  <Fragment key={i.id}>
                    <tr>
                      <td>{i.number || "Draft"} · {date(i.created)}<br /><StatusPill status={i.status || ""} invoice /></td>
                      <td className="amt">{money(i.total)}<br />{i.url && <a href={i.url} target="_blank" rel="noreferrer" className="small">View</a>}</td>
                    </tr>
                    {n === 0 && (i.lines?.length ?? 0) > 1 && i.lines!.map((l, k) => (
                      <tr key={k} className="inv-line"><td>{l.description}</td><td className="amt">{money(l.amount)}</td></tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section">
            <strong>Webhook log</strong>
            <ul className="log small" style={{ paddingLeft: 16 }}>
              {billing?.webhookLog.length ? billing.webhookLog.map((w, i) => (
                <li key={i}><code>{w.t}</code> · {time(w.at)}<br /><span className="muted">{w.d}</span></li>
              )) : <li className="muted">No webhooks received yet.</li>}
            </ul>
          </div>

          {!!billing?.disputes.length && (
            <div className="section">
              <strong>Open disputes</strong>
              <ul className="small" style={{ paddingLeft: 16 }}>
                {billing.disputes.map((d) => (
                  <li key={d.fingerprint}>{d.avId}: agent said {d.agentSaid.replace("_", " ")}. Charge held until the outcome is known.</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
      <DemoGuide />
    </>
  );
}

function DemoGuide() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        className="demo-guide-launcher"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        aria-controls="demo-guide-panel"
      >
        Demo guide
      </button>
    );
  }

  return (
    <aside className="demo-guide-panel" id="demo-guide-panel" aria-labelledby="demo-guide-title">
      <div className="demo-guide-heading">
        <div>
          <div className="demo-guide-kicker">VERDICT WALKTHROUGH</div>
          <h2 id="demo-guide-title">What to do and what to show</h2>
        </div>
        <button className="demo-guide-close" onClick={() => setOpen(false)} aria-label="Collapse demo guide" title="Collapse demo guide">
          ×
        </button>
      </div>
      <p className="demo-guide-intro">
        Triage sample security findings with AI evidence, human decisions, and Stripe test billing.
      </p>
      <ol className="demo-guide-steps">
        <li>
          <strong>Choose a ticket</strong>
          <p><b>Do:</b> Select a Jira ticket from the left. <b>Observe:</b> Sample AV IDs, scanner type, severity, code, and the developer&apos;s claim.</p>
        </li>
        <li>
          <strong>Review the findings</strong>
          <p><b>Do:</b> Click <b>Review all AV IDs with agent</b>, or review one finding. <b>Observe:</b> Recommendations, confidence, code evidence, remediation, and a draft ticket comment.</p>
        </li>
        <li>
          <strong>Make the human decision</strong>
          <p><b>Do:</b> Assess the recommendation and approve, classify, or dispute it. <b>Observe:</b> The decision is recorded; high and critical findings stay with a human.</p>
        </li>
        <li>
          <strong>Verify a fix</strong>
          <p><b>Do:</b> On an approved true positive, choose <b>Verify fix with agent</b>. <b>Observe:</b> The fix analysis, remaining risks, and resolution control.</p>
        </li>
        <li>
          <strong>Show usage and invoices</strong>
          <p><b>Do:</b> Point to the billing panel. Optionally click <b>Jump to month end</b> to advance the test clock. <b>Observe:</b> Usage, invoice, and webhook updates. This is sandbox-only.</p>
        </li>
      </ol>
      <p className="demo-guide-note">These are synthetic demo tickets, not findings from a connected repository. No real payment is taken in Stripe Sandbox.</p>
    </aside>
  );
}

function StatusPill({ status, invoice }: { status?: string; invoice?: boolean }) {
  if (!status) return <span className="pill grey">...</span>;
  const map: Record<string, string> = {
    active: "green", paid: "green", pending: "amber", open: "amber", draft: "grey",
    past_due: "red", uncollectible: "red", canceled: "grey", void: "grey",
  };
  const label = invoice ? status : status === "active" ? "Active" : status === "pending" ? "Awaiting webhook" : status.replace("_", " ");
  return <span className={`pill ${map[status] || "grey"}`}>{label}</span>;
}

function AvCard(props: {
  av: AV;
  review?: Review;
  decision?: Decision;
  fix?: Fix;
  settlement?: Settlement;
  resolved: boolean;
  disputedOpen: boolean;
  active: boolean;
  busy: Record<string, boolean>;
  onReview: () => void;
  onDecide: (action: "approve" | "dispute", reason?: string) => void;
  onResolve: (o: "code_fixed" | "accepted_fp") => void;
  onVerify: () => void;
  onResolved: () => void;
}) {
  const { av, review, decision, fix, settlement, resolved, disputedOpen, active, busy } = props;
  const [showCode, setShowCode] = useState(true);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const sevClass = av.severity === "critical" || av.severity === "high" ? "red" : av.severity === "medium" ? "amber" : "grey";
  const final = review?.policy.final;
  const isTp = final === "true_positive";

  return (
    <div className="av">
      <div className="av-head">
        <span className="av-id">{av.id}</span>
        <span className="pill">{av.scanner}</span>
        <span className={`pill ${sevClass}`}>{av.severity}</span>
        <strong>{av.title}</strong>
        <span className="spacer" />
        {resolved && <span className="pill green">Resolved</span>}
      </div>
      <div className="small muted" style={{ marginTop: 4 }}>
        {av.ruleId} · {av.cwe} · <code>{av.file}:{av.line}</code>{" "}
        <button className="btn small" onClick={() => setShowCode(!showCode)}>{showCode ? "Hide code" : "Show code"}</button>
      </div>
      {showCode && <pre className="code">{av.code}</pre>}
      <div className="claim"><strong>Developer&rsquo;s claim:</strong> &ldquo;{av.devClaim}&rdquo;</div>

      {!review && (
        <button className="btn primary" onClick={props.onReview} disabled={!active || busy[`review:${av.id}`]}>
          {busy[`review:${av.id}`] ? "Agent reviewing..." : "Review with agent"}
        </button>
      )}

      {review && final && (
        <div className={`verdict ${VERDICT_CLASS[final]}`}>
          <div className="row">
            <h4>{VERDICT_LABEL[final]}</h4>
            <span className="spacer" />
            <span className="small muted">confidence {Math.round(review.ai.confidence * 100)}%</span>
            <span className={`pill ${review.source === "live" ? "green" : "grey"}`} title={review.aiError || ""}>
              {review.source === "live" ? "Live AI" : "Cached analysis (AI offline)"}
            </span>
          </div>
          {final !== review.ai.verdict && (
            <div className="small"><strong>Agent&rsquo;s own view:</strong> {review.ai.verdict.replace("_", " ")}</div>
          )}
          <div>{review.ai.summary}</div>
          {!!review.ai.evidence.length && (
            <ul className="small">
              {review.ai.evidence.map((e, i) => <li key={i}>{e.claim} <span className="muted">({e.code_reference})</span></li>)}
            </ul>
          )}
          {review.ai.remediation && <div className="small"><strong>Fix:</strong> {review.ai.remediation}</div>}
          <div className="jira small"><strong>Draft ticket comment:</strong> {review.ai.jira_comment}</div>
          <ul className="notes">{review.policy.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          <span className={`chip ${review.billing.billed ? "billed" : "free"}`}>{review.billing.reason}</span>

          {/* AppSec decision */}
          {!decision && final !== "needs_human" && (
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" onClick={() => props.onDecide("approve")} disabled={busy[`decide:${av.id}`]}>Approve</button>
              <button className="btn danger" onClick={() => setDisputing(!disputing)}>Dispute</button>
            </div>
          )}
          {!decision && final === "needs_human" && (
            <div className="row" style={{ marginTop: 10 }}>
              <span className="small muted">AppSec decides:</span>
              <button className="btn" onClick={() => props.onDecide("approve", "AppSec decided: false positive")} disabled={busy[`decide:${av.id}`]}>False positive</button>
              <button className="btn danger" onClick={() => props.onDecide("approve", "AppSec decided: true positive")} disabled={busy[`decide:${av.id}`]}>True positive</button>
            </div>
          )}
          {disputing && !decision && (
            <div className="box">
              <div className="small muted">Disputing does not refund anything. The charge stays until the real outcome shows who was right.</div>
              <textarea className="input" rows={2} placeholder="Reason (goes in the audit trail)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ marginTop: 6 }} />
              <button className="btn danger small" style={{ marginTop: 6 }} onClick={() => props.onDecide("dispute", reason)} disabled={busy[`decide:${av.id}`]}>
                Submit dispute
              </button>
            </div>
          )}
          {decision && (
            <div className="box small">
              <span className={`pill ${decision.status === "approved" ? "green" : "red"}`}>{decision.status}</span> {decision.message}
            </div>
          )}

          {/* Outcome of a dispute */}
          {decision?.status === "disputed" && disputedOpen && !settlement && (
            <div className="box small">
              <strong>What happened next?</strong> <span className="muted">In production this comes from the next scan and the ticket; here you trigger it.</span>
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn small" onClick={() => props.onResolve("code_fixed")} disabled={busy[`resolve:${av.id}`]}>
                  Dev changed the code, finding gone
                </button>
                <button className="btn small" onClick={() => props.onResolve("accepted_fp")} disabled={busy[`resolve:${av.id}`]}>
                  Closed as false positive, code unchanged
                </button>
              </div>
            </div>
          )}
          {settlement && (
            <span className={`chip ${settlement.money === "refunded" ? "refund" : "billed"}`}>{settlement.message}</span>
          )}

          {/* Fix verification for true positives */}
          {isTp && av.fixedCode && decision?.status === "approved" && (
            <div className="box">
              <strong className="small">Developer submitted a fix</strong>
              <pre className="code">{av.fixedCode}</pre>
              {!fix ? (
                <button className="btn primary small" onClick={props.onVerify} disabled={busy[`fix:${av.id}`]}>
                  {busy[`fix:${av.id}`] ? "Agent checking fix..." : "Verify fix with agent"}
                </button>
              ) : (
                <div className={`verdict ${fix.check.fixed ? "fp" : "tp"}`}>
                  <h4>{fix.check.fixed ? "Fix verified" : "Fix does not close the issue"}</h4>
                  <div className="small">{fix.check.summary}</div>
                  {!!fix.check.remaining_risks.length && (
                    <ul className="small">{fix.check.remaining_risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  )}
                  <div className="jira small"><strong>Draft ticket comment:</strong> {fix.check.jira_comment}</div>
                  <span className={`chip ${fix.billing.billed ? "billed" : "free"}`}>{fix.billing.reason}</span>
                  {fix.check.fixed && !resolved && (
                    <div><button className="btn small" style={{ marginTop: 8 }} onClick={props.onResolved}>AppSec: mark resolved</button></div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
