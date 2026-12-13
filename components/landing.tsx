"use client";

import { useState } from "react";
import { FIX_CENTS, HOURLY_USD, MANUAL_MIN, PLATFORM_CENTS, PREPARED_MIN, REVIEW_CENTS, impact, reviewTotalCents } from "@/lib/pricing";
import { Icon, usd } from "./ui";

const fmt = (n: number) => n.toLocaleString("en-US");
const usd0 = (cents: number) => `$${fmt(Math.round(cents / 100))}`;

// Illustrative bank sizes for the calculator (assumptions, not customer data): two releases
// per app per month with about ten disputed findings each, so 20 findings per app a month.
const PRESETS = [
  { label: "100 apps", findings: 2000, fixes: 300 },
  { label: "250 apps", findings: 5000, fixes: 750 },
  { label: "500 apps", findings: 10000, fixes: 1500 },
];

export function PricingCalculator() {
  const [findings, setFindings] = useState(10000);
  const [fixes, setFixes] = useState(1500);
  const saved = impact(findings);
  const reviews = reviewTotalCents(findings);
  const total = PLATFORM_CENTS + reviews + fixes * FIX_CENTS;
  const multiple = total ? (saved.usd * 100) / total : 0;

  return (
    <div className="calc">
      <div className="calc-inputs">
        <div className="calc-presets" role="group" aria-label="Example bank sizes">
          {PRESETS.map((p) => (
            <button key={p.label} type="button"
              className={`calc-preset ${findings === p.findings && fixes === p.fixes ? "on" : ""}`}
              onClick={() => { setFindings(p.findings); setFixes(p.fixes); }}>
              {p.label}<small>{fmt(p.findings)} findings / mo</small>
            </button>
          ))}
        </div>
        <label className="calc-field">
          <span className="calc-label">Findings reviewed per month <b>{fmt(findings)}</b></span>
          <input type="range" min={0} max={20000} step={250} value={findings}
            onChange={(e) => setFindings(Number(e.target.value))} aria-label="Findings reviewed per month" />
          <span className="calc-scale"><span>0</span><span>5,000</span><span>10,000</span><span>20,000</span></span>
        </label>
        <label className="calc-field">
          <span className="calc-label">Fixes verified per month <b>{fmt(fixes)}</b></span>
          <input type="range" min={0} max={4000} step={50} value={fixes}
            onChange={(e) => setFixes(Number(e.target.value))} aria-label="Fixes verified per month" />
          <span className="calc-scale"><span>0</span><span>2,000</span><span>4,000</span></span>
        </label>
        <div className="calc-saved">
          <span className="calc-saved-num">{usd0(saved.usd * 100)}</span>
          <span>
            AppSec time saved each month ({fmt(Math.round(saved.hours))} h)
            <small>Assumptions: {MANUAL_MIN} min to triage a disputed finding by hand, {PREPARED_MIN} min to approve a prepared case, ${HOURLY_USD} an hour.</small>
          </span>
        </div>
        <p className="calc-note">
          <Icon.Fingerprint size={14} /> A finding re-reported by a later scan is matched by fingerprint and never counted again.
        </p>
      </div>

      <div className="calc-invoice" aria-live="polite">
        <div className="calc-invoice-head">
          <span>Estimated monthly invoice</span>
          <span className="calc-badge">Enterprise</span>
        </div>
        <div className="calc-line"><span>Enterprise platform</span><span>{usd(PLATFORM_CENTS)}</span></div>
        <div className="calc-line">
          <span>Findings reviewed<em>{fmt(findings)} × {usd(REVIEW_CENTS)}</em></span>
          <span>{usd(reviews)}</span>
        </div>
        {fixes > 0 && (
          <div className="calc-line">
            <span>Fixes verified<em>{fmt(fixes)} × {usd(FIX_CENTS)}</em></span>
            <span>{usd(fixes * FIX_CENTS)}</span>
          </div>
        )}
        <div className="calc-total"><span>Total</span><span>{usd(total)}</span></div>
        <div className="calc-effective">
          {findings > 0
            ? <>AppSec time saved is worth about {multiple.toFixed(1)}× the invoice</>
            : <>Move the slider to estimate</>}
        </div>
      </div>
    </div>
  );
}

export function SignupForm() {
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, company }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed");
      window.location.href = data.url;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="signup" onSubmit={start}>
      <label className="field">
        <span>Work email</span>
        <input className="input" placeholder="you@company.com" type="email" required value={email}
          onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <label className="field">
        <span>Company</span>
        <input className="input" placeholder="Acme Payments" required value={company}
          onChange={(e) => setCompany(e.target.value)} autoComplete="organization" />
      </label>
      <button className="btn primary lg" disabled={busy}>
        {busy ? "Opening Stripe Checkout…" : <>Subscribe with Stripe Checkout <Icon.Arrow size={16} /></>}
      </button>
      {error && <div className="form-error" role="alert">{error}</div>}
      <p className="signup-card-hint">
        <span className="test-card">4242 4242 4242 4242</span> any future date, any CVC. Sandbox only: no real payment is taken.
      </p>
    </form>
  );
}
