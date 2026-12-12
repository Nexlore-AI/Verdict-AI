"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TICKETS, slaFor, type Finding, type VerdictKind } from "@/lib/data";
import { Icon, Logo, usd } from "@/components/ui";
import { FindingCard, SourceBadge } from "@/components/console/FindingCard";
import { BillingPanel } from "@/components/console/BillingPanel";
import type { Billing, DecisionAction, Fix, LocalDecision, Review, Saved, Settlement, Status } from "@/components/console/types";

const STORE = "verdict:v2";
const empty: Saved = { reviews: {}, decisions: {}, fixes: {}, settlements: {} };
const ALL = TICKETS.flatMap((t) => t.findings);
// Used only for the labelled estimate in the KPI strip.
const MANUAL_MIN = 40;
const PREPARED_MIN = 5;

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

function statusFor(final: VerdictKind | undefined, action: DecisionAction | undefined, disputeOpen: boolean): Status {
  switch (action) {
    case "approve":
      return final === "true_positive" ? { label: "Confirmed · remediate", tone: "red" } : { label: "Closed · false positive", tone: "green" };
    case "decide_fp": return { label: "Closed · false positive", tone: "green" };
    case "decide_tp": return { label: "Confirmed · remediate", tone: "red" };
    case "dispute": return disputeOpen ? { label: "Disputed", tone: "amber" } : { label: "Dispute settled", tone: "grey" };
    case "request_evidence": return { label: "Evidence requested", tone: "amber" };
    case "accept_risk": return { label: "Risk accepted · 90d", tone: "violet" };
    case "resolved": return { label: "Resolved · fix verified", tone: "green" };
  }
  if (final === "false_positive") return { label: "Agent: false positive", tone: "blue" };
  if (final === "true_positive") return { label: "Agent: true positive", tone: "red" };
  if (final === "needs_human") return { label: "Needs AppSec", tone: "amber" };
  return { label: "Not reviewed", tone: "grey" };
}

export default function Console() {
  const [customer, setCustomer] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<Saved>(empty);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [ticketId, setTicketId] = useState(TICKETS[0].id);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [waitedLong, setWaitedLong] = useState(false);
  const [guide, setGuide] = useState(false);

  const load = useCallback((id: string) => {
    localStorage.setItem("verdict:customer", id);
    setCustomer(id);
    const raw = localStorage.getItem(`${STORE}:${id}`);
    setSaved(raw ? { ...empty, ...JSON.parse(raw) } : empty);
  }, []);

  // Who is this? The customer ID comes back from Stripe Checkout's success URL.
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("customer");
    const id = fromUrl || localStorage.getItem("verdict:customer");
    if (id) load(id);
    setReady(true);
    const t = setTimeout(() => setWaitedLong(true), 20000);
    return () => clearTimeout(t);
  }, [load]);

  const persist = useCallback(
    (fn: (s: Saved) => Saved) => {
      setSaved((prev) => {
        const next = fn(prev);
        if (customer) localStorage.setItem(`${STORE}:${customer}`, JSON.stringify(next));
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
      /* keep the last state */
    }
  }, [customer]);

  useEffect(() => {
    refreshBilling();
    const fast = billing?.status !== "active" || billing?.clock?.status === "advancing";
    const id = setInterval(refreshBilling, fast ? 3000 : 8000);
    return () => clearInterval(id);
  }, [refreshBilling, billing?.status, billing?.clock?.status]);

  const active = billing?.status === "active";
  const ticket = TICKETS.find((t) => t.id === ticketId)!;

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

  const reviewOne = async (f: Finding) => {
    const r = await post<Review>("/api/review", { customer, findingId: f.id });
    persist((s) => ({ ...s, reviews: { ...s.reviews, [f.id]: r } }));
  };
  const review = (f: Finding) => run(`review:${f.id}`, () => reviewOne(f));
  const reviewAll = () =>
    run(`all:${ticket.id}`, async () => {
      for (const f of ticket.findings) {
        if (saved.reviews[f.id]) continue;
        setBusy((b) => ({ ...b, [`review:${f.id}`]: true }));
        try {
          await reviewOne(f);
        } finally {
          setBusy((b) => ({ ...b, [`review:${f.id}`]: false }));
        }
      }
    });

  const decide = (f: Finding, action: DecisionAction, reason?: string) =>
    run(`decide:${f.id}`, async () => {
      const res = await post<{ message: string; expiresAt?: number; linkedDispute?: Settlement }>("/api/decision", {
        customer, findingId: f.id, action, reason, reviewer: "AppSec engineer",
      });
      const d: LocalDecision = { action, message: res.message, reason, expiresAt: res.expiresAt, at: Math.floor(Date.now() / 1000) };
      persist((s) => {
        const next = { ...s, decisions: { ...s.decisions, [f.id]: d } };
        if (res.linkedDispute) {
          next.settlements = { ...s.settlements, [res.linkedDispute.findingId]: res.linkedDispute };
          d.message = `${res.message} The open dispute on ${res.linkedDispute.findingId} settled: ${res.linkedDispute.message}`;
        }
        return next;
      });
    });

  const resolveOutcome = (f: Finding, outcome: "code_fixed" | "accepted_fp") =>
    run(`resolve:${f.id}`, async () => {
      const r = saved.reviews[f.id];
      if (!r) throw new Error("Show the analysis for this finding first.");
      const res = await post<{ settlement: Settlement }>("/api/resolve", { customer, fingerprint: r.fingerprint, outcome });
      persist((s) => ({ ...s, settlements: { ...s.settlements, [f.id]: res.settlement } }));
    });

  const verify = (f: Finding) =>
    run(`fix:${f.id}`, async () => {
      const res = await post<Fix>("/api/verify-fix", { customer, findingId: f.id });
      persist((s) => ({ ...s, fixes: { ...s.fixes, [f.id]: res } }));
    });

  const advance = () => run("clock", async () => { await post("/api/clock", { customer }); });
  const sync = () => run("sync", async () => { await post("/api/sync", { customer }); });

  // Server state first (it follows the workspace to any device), browser state for the detail.
  const view = useMemo(() => {
    const out: Record<string, {
      final?: VerdictKind; serverVerdict?: VerdictKind; action?: DecisionAction; at?: number;
      disputeOpen: boolean; status: Status;
    }> = {};
    for (const f of ALL) {
      const review = saved.reviews[f.id];
      const serverVerdict = billing?.reviewed.find((r) => r.findingId === f.id)?.verdict;
      const final = review?.policy.final ?? serverVerdict;
      const server = billing?.decisions.find((d) => d.findingId === f.id);
      const action = server?.action ?? saved.decisions[f.id]?.action;
      const disputeOpen = !!billing?.disputes.some(
        (d) => d.findingId === f.id || (!!review && d.fingerprint === review.fingerprint)
      );
      out[f.id] = { final, serverVerdict, action, at: server?.at, disputeOpen, status: statusFor(final, action, disputeOpen) };
    }
    return out;
  }, [saved, billing]);

  const kpi = useMemo(() => {
    const billed = billing?.reviewed.length ?? 0;
    const rescans = Object.values(saved.reviews).filter(
      (r) => !r.billing.billed && r.billing.firstSeenAs && r.billing.firstSeenAs !== r.findingId
    ).length;
    const decisions = billing?.decisions ?? [];
    const approve = decisions.filter((d) => d.action === "approve").length;
    const dispute = decisions.filter((d) => d.action === "dispute").length;
    const awaiting = ALL.filter((f) => view[f.id]?.final && !view[f.id]?.action).length;
    const openTp = ALL.filter((f) => {
      const v = view[f.id];
      return v && (v.action === "decide_tp" || (v.action === "approve" && v.final === "true_positive"));
    });
    const nearest = openTp.length ? Math.min(...openTp.map((f) => slaFor(f).left)) : null;
    const injections = Object.values(saved.reviews).filter((r) => r.injection.length).length;
    return {
      billed, rescans, approve, dispute, awaiting, openTp: openTp.length, nearest, injections,
      agreement: approve + dispute ? Math.round((approve / (approve + dispute)) * 100) : null,
      savedHours: ((billed + rescans) * (MANUAL_MIN - PREPARED_MIN)) / 60,
    };
  }, [billing, saved, view]);

  if (!ready) return <div className="console-loading"><span className="spin dark" /></div>;
  if (!customer) return <NoWorkspace onOpen={load} />;

  const allReviewed = ticket.findings.every((f) => saved.reviews[f.id]);

  return (
    <div className="console">
      <header className="ctop">
        <a href="/" aria-label="Verdict home"><Logo /></a>
        <span className="ctop-div" />
        <div className="ctop-ws">
          <span className="ctop-label">AppSec console</span>
          <b>{billing?.customer.name ?? "Workspace"}</b>
        </div>
        <span className="sandbox-badge">Sandbox · test mode</span>
        <span className="spacer" />
        {billing?.clock && (
          <span className="ctop-clock" title="Stripe test clock time for this customer">
            <Icon.Clock size={14} />{" "}
            {billing.clock.status === "advancing"
              ? "Clock moving…"
              : new Date(billing.clock.frozen_time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
          </span>
        )}
        <AccountStatus status={billing?.status} />
        <button className="btn sm" onClick={() => setGuide(!guide)} aria-expanded={guide}><Icon.Book size={14} /> Demo guide</button>
      </header>

      {billing && billing.status !== "active" && (
        <div className={`cbanner ${billing.status === "past_due" ? "red" : "amber"}`}>
          {billing.status === "past_due" ? <Icon.Alert size={16} /> : <span className="spin dark" />}
          <span>
            {billing.status === "past_due"
              ? "Payment failed (Stripe's invoice.payment_failed webhook). New reviews are paused."
              : billing.status === "canceled"
                ? "This subscription was cancelled."
                : "Waiting for Stripe's checkout.session.completed webhook to unlock this workspace…"}
          </span>
          {waitedLong && billing.status === "pending" && (
            <button className="btn sm" onClick={sync} disabled={busy.sync}>Webhook late? Check Stripe directly</button>
          )}
        </div>
      )}
      {error && (
        <div className="cbanner red" role="alert">
          <Icon.Alert size={16} /><span>{error}</span>
          <button className="link-btn" onClick={() => setError("")}>Dismiss</button>
        </div>
      )}

      <section className="kpis" aria-label="Team metrics">
        <div className="kpi">
          <span>Findings reviewed</span>
          <b>{kpi.billed}</b>
          <small>{kpi.rescans ? `+${kpi.rescans} re-scan${kpi.rescans > 1 ? "s" : ""} not billed` : "billed once each"}</small>
        </div>
        <div className="kpi">
          <span>AppSec agreed with agent</span>
          <b>{kpi.agreement === null ? "–" : `${kpi.agreement}%`}</b>
          <small>{kpi.approve} approved · {kpi.dispute} disputed</small>
        </div>
        <div className="kpi">
          <span>Awaiting AppSec</span>
          <b>{kpi.awaiting}</b>
          <small>{kpi.injections ? `${kpi.injections} injection attempt${kpi.injections > 1 ? "s" : ""} caught` : "agent recommends, people decide"}</small>
        </div>
        <div className="kpi">
          <span>Open true positives</span>
          <b>{kpi.openTp}</b>
          <small>{kpi.nearest === null ? "no SLA clock running" : `nearest SLA ${kpi.nearest}d`}</small>
        </div>
        <div className="kpi">
          <span>Est. AppSec time saved</span>
          <b>{kpi.savedHours.toFixed(1)}h</b>
          <small>assumes {MANUAL_MIN} → {PREPARED_MIN} min per case</small>
        </div>
        <div className="kpi kpi-accent">
          <span>This period (Stripe)</span>
          <b>{billing?.upcoming ? usd(billing.upcoming.total) : "–"}</b>
          <small>upcoming invoice, live</small>
        </div>
      </section>

      <div className="cgrid">
        <nav className="queue" aria-label="Tickets">
          <div className="panel-head"><h2>Disputed tickets</h2><span className="muted">{ALL.length} findings</span></div>
          {TICKETS.map((t) => {
            const done = t.findings.filter((f) => view[f.id]?.final).length;
            const decided = t.findings.filter((f) => view[f.id]?.action).length;
            const on = t.id === ticketId;
            return (
              <div key={t.id} className={`qticket ${on ? "on" : ""}`}>
                <button className="qticket-btn" onClick={() => setTicketId(t.id)} aria-current={on}>
                  <span className="qticket-top"><b>{t.id}</b><SourceBadge system={t.source} /></span>
                  <span className="qticket-app">{t.app}</span>
                  <span className="qticket-rel">{t.release}</span>
                  <span className="qprog"><i style={{ width: `${(done / t.findings.length) * 100}%` }} /></span>
                  <span className="qticket-count">{done}/{t.findings.length} reviewed · {decided} decided</span>
                </button>
                {on && (
                  <ul className="qfindings">
                    {t.findings.map((f) => (
                      <li key={f.id}>
                        <a href={`#f-${f.id}`}>
                          <i className={`dot sev-dot-${f.severity}`} />
                          <code>{f.source.record}</code>
                          <span className={`qstatus tone-${view[f.id]?.status.tone}`}>{view[f.id]?.status.label}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          <p className="queue-note">Synthetic sample services written for this demo. No real company code.</p>
        </nav>

        <main className="cmain">
          <section className="thead">
            <div className="thead-main">
              <div className="thead-ids">
                <SourceBadge system={ticket.source} />
                <span className="muted">Jira · {ticket.id}</span>
              </div>
              <h1>{ticket.app} <span>{ticket.release}</span></h1>
              <p>
                {ticket.requestedBy} disputes {ticket.findings.length} findings as false positives. The agent prepares each
                case; AppSec decides.
              </p>
              {ticket.note && <div className="rescan-note"><Icon.Fingerprint size={14} /> <span><b>Re-scan.</b> {ticket.note}</span></div>}
            </div>
            <button className="btn primary lg" onClick={reviewAll} disabled={!active || busy[`all:${ticket.id}`] || allReviewed}>
              {busy[`all:${ticket.id}`]
                ? <><span className="spin" /> Agent reviewing…</>
                : allReviewed ? <><Icon.Check size={16} /> All reviewed</> : <><Icon.Spark size={16} /> Review all with agent</>}
            </button>
          </section>

          {ticket.findings.map((f) => {
            const v = view[f.id];
            const r = saved.reviews[f.id];
            return (
              <FindingCard
                key={f.id}
                finding={f}
                review={r}
                serverVerdict={v?.serverVerdict}
                decision={v?.action ? { action: v.action, at: v.at ?? 0 } : undefined}
                local={saved.decisions[f.id]}
                fix={saved.fixes[f.id]}
                fixVerified={!!(r && billing?.fixesVerified.includes(r.fingerprint))}
                settlement={saved.settlements[f.id]}
                disputeOpen={v?.disputeOpen ?? false}
                status={v?.status ?? { label: "Not reviewed", tone: "grey" }}
                active={active}
                busy={busy}
                onReview={() => review(f)}
                onDecide={(a, reason) => decide(f, a, reason)}
                onResolveOutcome={(o) => resolveOutcome(f, o)}
                onVerify={() => verify(f)}
              />
            );
          })}
        </main>

        <BillingPanel billing={billing} active={active} busy={!!busy.clock} onAdvance={advance} />
      </div>

      {guide && <DemoGuide onClose={() => setGuide(false)} />}
    </div>
  );
}

function AccountStatus({ status }: { status?: string }) {
  const map: Record<string, [string, string]> = {
    active: ["Active", "green"], pending: ["Awaiting webhook", "amber"], past_due: ["Past due", "red"], canceled: ["Cancelled", "grey"],
  };
  const [label, tone] = map[status ?? ""] ?? ["Loading", "grey"];
  return <span className={`status status-${tone}`}><i className="status-dot" />{label}</span>;
}

function NoWorkspace({ onOpen }: { onOpen: (id: string) => void }) {
  const [id, setId] = useState("");
  const valid = /^cus_[A-Za-z0-9]+$/.test(id.trim());
  return (
    <main className="noworkspace">
      <div className="nw-card">
        <Logo />
        <h1>No workspace on this device yet</h1>
        <p>Start a sandbox subscription with Stripe Checkout and you&apos;ll land back here with three sample tickets.</p>
        <a className="btn primary lg" href="/#start">Start a sandbox workspace <Icon.Arrow size={16} /></a>
        <div className="nw-or"><span>or reopen one</span></div>
        <form className="nw-form" onSubmit={(e) => { e.preventDefault(); if (valid) onOpen(id.trim()); }}>
          <input className="input" placeholder="Workspace ID (cus_…)" value={id} onChange={(e) => setId(e.target.value)} aria-label="Workspace ID" />
          <button className="btn" disabled={!valid}>Open</button>
        </form>
        <p className="hint">Decisions and billing are stored in Stripe, so they follow the workspace to any device.</p>
      </div>
    </main>
  );
}

function DemoGuide({ onClose }: { onClose: () => void }) {
  return (
    <aside className="guide" aria-labelledby="guide-title">
      <div className="guide-head">
        <div>
          <span className="eyebrow">Walkthrough</span>
          <h2 id="guide-title">What to click and what to show</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close the demo guide"><Icon.X size={16} /></button>
      </div>
      <ol>
        <li><b>Review a ticket.</b> Click <em>Review all with agent</em> on JIRA-4812. Each finding gets quoted evidence, four policy checks and a draft comment.</li>
        <li><b>Show the guardrails.</b> AVIT0010423 is high severity, so it is held for a human. On JIRA-4830, DD-8820 has a comment telling the AI what to say: it is caught and ignored.</li>
        <li><b>Decide like AppSec.</b> Approve, dispute with a reason, send back for evidence or accept the risk. Each decision shows the write-back it would make to ServiceNow or DefectDojo.</li>
        <li><b>Verify a fix.</b> Approve the true positive AVIT0010425, then <em>Verify fix with agent</em> and mark it resolved.</li>
        <li><b>Re-scans are free.</b> Open JIRA-4877: the same code under new AVIT numbers, so nothing is billed.</li>
        <li><b>Close the month.</b> <em>Jump to month end</em> moves the Stripe test clock. The invoice is charged and the webhook logs it.</li>
      </ol>
      <p className="guide-note">Synthetic tickets and Stripe test mode only. No real payment is taken.</p>
    </aside>
  );
}
