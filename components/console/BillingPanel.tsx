"use client";

import { Fragment, useState } from "react";
import { REVIEW_TIERS } from "@/lib/pricing";
import { Icon, usd } from "@/components/ui";
import type { Billing } from "./types";

const date = (t?: number | null) =>
  t ? new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–";
const time = (t: number) =>
  new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const INV_TONE: Record<string, string> = { paid: "green", open: "amber", draft: "grey", void: "grey", uncollectible: "red" };
const WH_LABEL: Record<string, string> = {
  "checkout.session.completed": "Checkout completed",
  "invoice.paid": "Invoice paid",
  "invoice.payment_failed": "Payment failed",
  "customer.subscription.updated": "Subscription updated",
  "customer.subscription.deleted": "Subscription cancelled",
  manual_sync: "Manual check",
};

export function BillingPanel({
  billing, active, busy, onAdvance,
}: {
  billing: Billing | null;
  active: boolean;
  busy: boolean;
  onAdvance: () => void;
}) {
  const [openInv, setOpenInv] = useState<string | null>(null);
  const lines = billing?.upcoming?.lines ?? [];
  const qty = (price?: string) =>
    lines.filter((l) => price && l.price === price).reduce((n, l) => n + (l.quantity ?? 0), 0);
  const reviews = qty(billing?.catalog?.avReviewPrice);
  const fixes = qty(billing?.catalog?.fixVerifyPrice);
  // Meter events reach the invoice after Stripe aggregates them (usually under a minute).
  // Anything recorded but not yet on an invoice or the preview is shown as syncing.
  const invoiced = (price?: string) =>
    (billing?.invoices ?? []).flatMap((i) => i.lines ?? [])
      .filter((l) => price && l.price === price)
      .reduce((n, l) => n + (l.quantity ?? 0), 0);
  const pendingReviews = Math.max(0, (billing?.reviewed.length ?? 0) - reviews - invoiced(billing?.catalog?.avReviewPrice));
  const pendingFixes = Math.max(0, (billing?.fixesVerified.length ?? 0) - fixes - invoiced(billing?.catalog?.fixVerifyPrice));
  const tierCap = REVIEW_TIERS[0].upTo ?? 1000;
  const advancing = billing?.clock?.status === "advancing";

  return (
    <aside className="billing" aria-label="Billing, live from Stripe">
      <div className="panel-head">
        <h2><Icon.Receipt size={16} /> Billing</h2>
        <span className="live"><i /> Live from Stripe</span>
      </div>

      <div className="usage">
        <div className="usage-row">
          <div>
            <span className="usage-label">Findings reviewed</span>
            <b className="usage-num">{reviews}</b>
            {pendingReviews > 0 && (
              <span className="syncing" title="Meter events are sent instantly; Stripe adds them to the invoice within about a minute.">
                <i /> +{pendingReviews} syncing to Stripe
              </span>
            )}
          </div>
          <div className="usage-rate">{usd(REVIEW_TIERS[0].cents)} each<small>tier 1 of 3</small></div>
        </div>
        <div className="tierbar" title={`Tier 1 covers the first ${tierCap.toLocaleString()} findings each month`}>
          <i style={{ width: `${Math.max(1.5, Math.min(100, (reviews / tierCap) * 100))}%` }} />
        </div>
        <div className="tier-scale"><span>0</span><span>{tierCap.toLocaleString()} → {usd(REVIEW_TIERS[1].cents)}</span></div>
        <div className="usage-row compact">
          <div>
            <span className="usage-label">Fixes verified</span><b className="usage-num sm">{fixes}</b>
            {pendingFixes > 0 && <span className="syncing"><i /> +{pendingFixes} syncing</span>}
          </div>
          <div className="usage-rate">$0.50 each</div>
        </div>
      </div>

      <div className="panel-sec">
        <div className="sec-head">
          <strong>Upcoming invoice</strong>
          <span className="muted">
            {billing?.subscription ? `${date(billing.subscription.current_period_start)} – ${date(billing.subscription.current_period_end)}` : ""}
          </span>
        </div>
        {billing?.upcoming ? (
          <>
            <table className="inv-lines">
              <tbody>
                {billing.upcoming.lines.map((l, i) => (
                  <tr key={i} className={l.amount < 0 ? "neg" : ""}>
                    <td>{l.description}</td>
                    <td>{usd(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="inv-total"><span>Total so far</span><b>{usd(billing.upcoming.total)}</b></div>
            <p className="hint">Meter events reach Stripe within seconds to a minute.</p>
          </>
        ) : (
          <p className="hint">{advancing ? "Stripe is closing the month…" : billing?.upcomingError || "Loading from Stripe…"}</p>
        )}
        <button className="btn block" onClick={onAdvance} disabled={!active || busy || advancing}>
          {advancing ? <><span className="spin dark" /> Test clock advancing…</> : <><Icon.Clock size={15} /> Jump to month end (test clock)</>}
        </button>
        <p className="hint">Stripe closes the period, invoices the meters and charges the saved test card. The webhook logs it below.</p>
      </div>

      <div className="panel-sec">
        <div className="sec-head"><strong>Invoices</strong></div>
        {billing?.invoices.length ? (
          <ul className="invoices">
            {billing.invoices.map((i) => (
              <Fragment key={i.id}>
                <li>
                  <button className="inv-btn" onClick={() => setOpenInv(openInv === i.id ? null : i.id)}>
                    <span>
                      <b>{i.number || "Draft"}</b>
                      <small>{date(i.created)}</small>
                    </span>
                    <span className={`status status-${INV_TONE[i.status || ""] || "grey"}`}>{i.status}</span>
                    <b>{usd(i.total)}</b>
                  </button>
                  {i.url && <a className="inv-link" href={i.url} target="_blank" rel="noreferrer">Hosted invoice ↗</a>}
                </li>
                {openInv === i.id && (i.lines?.length ?? 0) > 0 && (
                  <li className="inv-detail">
                    {i.lines!.map((l, n) => (
                      <div key={n} className={l.amount < 0 ? "neg" : ""}><span>{l.description}</span><span>{usd(l.amount)}</span></div>
                    ))}
                  </li>
                )}
              </Fragment>
            ))}
          </ul>
        ) : (
          <p className="hint">No invoices yet.</p>
        )}
      </div>

      <div className="panel-sec">
        <div className="sec-head"><strong><Icon.Webhook size={14} /> Webhook log</strong></div>
        <ol className="timeline">
          {billing?.webhookLog.length ? (
            billing.webhookLog.map((w, i) => (
              <li key={i} className={w.t === "invoice.payment_failed" ? "bad" : ""}>
                <span className="tl-dot" />
                <div>
                  <b>{WH_LABEL[w.t] ?? w.t}</b> <code>{w.t}</code>
                  <small>{time(w.at)} · {w.d}</small>
                </div>
              </li>
            ))
          ) : (
            <li className="muted"><span className="tl-dot" /><div>No webhooks received yet.</div></li>
          )}
        </ol>
      </div>

      {(!!billing?.disputes.length || !!billing?.refunded.length) && (
        <div className="panel-sec">
          <div className="sec-head"><strong>Disputes and refunds</strong></div>
          <ul className="mini-list">
            {billing!.disputes.map((d) => (
              <li key={d.fingerprint}>
                <span className="status status-amber">Open</span>
                <span>{d.findingId}: agent said {d.agentSaid.replace("_", " ")}. Charge held until the outcome is known.</span>
              </li>
            ))}
            {billing!.refunded.map((r) => (
              <li key={r.fingerprint}>
                <span className="status status-green">Refund</span>
                <span>Fingerprint {r.fingerprint}: {usd(-r.cents)} on the next invoice</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
