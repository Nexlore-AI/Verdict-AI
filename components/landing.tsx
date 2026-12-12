"use client";

import { useState } from "react";
import { FIX_CENTS, PLATFORM_CENTS, REVIEW_TIERS, reviewTotalCents } from "@/lib/pricing";
import { Icon, usd } from "./ui";

const fmt = (n: number) => n.toLocaleString("en-US");

// Illustrative team sizes for the calculator (not customer data).
const PRESETS = [
  { label: "Scale-up", findings: 400, fixes: 80 },
  { label: "Mid-size", findings: 1500, fixes: 300 },
  { label: "Enterprise", findings: 8000, fixes: 1200 },
];
// Same assumption the console states: about 40 minutes of manual triage per disputed
// finding, about 5 to approve a prepared case.
const MANUAL_MIN = 40;
const PREPARED_MIN = 5;

export function PricingCalculator() {
  const [findings, setFindings] = useState(1500);
  const [fixes, setFixes] = useState(300);
  const hours = Math.round((findings * (MANUAL_MIN - PREPARED_MIN)) / 60);

  // Split the findings across the graduated tiers, as Stripe will.
  let prev = 0;
  const tiers = REVIEW_TIERS.map((t) => {
    const cap = t.upTo ?? Infinity;
    const qty = Math.max(0, Math.min(findings, cap) - prev);
    const from = prev + 1;
    prev = cap;
    return { ...t, qty, from };
  }).filter((t) => t.qty > 0);
  const reviews = reviewTotalCents(findings);
  const total = PLATFORM_CENTS + reviews + fixes * FIX_CENTS;
  const effective = findings ? (reviews / findings) : 0;

  return (
    <div className="calc">
      <div className="calc-inputs">
        <div className="calc-presets" role="group" aria-label="Example team sizes">
          {PRESETS.map((p) => (
            <button key={p.label} type="button"
              className={`calc-preset ${findings === p.findings && fixes === p.fixes ? "on" : ""}`}
              onClick={() => { setFindings(p.findings); setFixes(p.fixes); }}>
              {p.label}<small>{fmt(p.findings)} / mo</small>
            </button>
          ))}
        </div>
        <label className="calc-field">
          <span className="calc-label">Findings reviewed per month <b>{fmt(findings)}</b></span>
          <input type="range" min={0} max={10000} step={50} value={findings}
            onChange={(e) => setFindings(Number(e.target.value))} aria-label="Findings reviewed per month" />
          <span className="calc-scale"><span>0</span><span>1,000</span><span>5,000</span><span>10,000</span></span>
        </label>
        <label className="calc-field">
          <span className="calc-label">Fixes verified per month <b>{fmt(fixes)}</b></span>
          <input type="range" min={0} max={2000} step={25} value={fixes}
            onChange={(e) => setFixes(Number(e.target.value))} aria-label="Fixes verified per month" />
          <span className="calc-scale"><span>0</span><span>1,000</span><span>2,000</span></span>
        </label>
        <div className="calc-saved">
          <span className="calc-saved-num">{fmt(hours)} h</span>
          <span>
            AppSec time freed each month
            <small>Assumes about {MANUAL_MIN} min to triage a disputed finding by hand and {PREPARED_MIN} min to approve a prepared case.</small>
          </span>
        </div>
        <p className="calc-note">
          <Icon.Fingerprint size={14} /> A finding re-reported by a later scan is matched by fingerprint and never counted again.
        </p>
      </div>

      <div className="calc-invoice" aria-live="polite">
        <div className="calc-invoice-head">
          <span>Estimated monthly invoice</span>
          <span className="calc-badge">Graduated pricing</span>
        </div>
        <div className="calc-line"><span>Platform</span><span>{usd(PLATFORM_CENTS)}</span></div>
        {tiers.map((t) => (
          <div className="calc-line" key={t.cents}>
            <span>
              Findings {fmt(t.from)}–{t.upTo ? fmt(Math.min(t.upTo, findings)) : fmt(findings)}
              <em>{fmt(t.qty)} × {usd(t.cents)}</em>
            </span>
            <span>{usd(t.qty * t.cents)}</span>
          </div>
        ))}
        {fixes > 0 && (
          <div className="calc-line">
            <span>Fixes verified<em>{fmt(fixes)} × {usd(FIX_CENTS)}</em></span>
            <span>{usd(fixes * FIX_CENTS)}</span>
          </div>
        )}
        <div className="calc-total"><span>Total</span><span>{usd(total)}</span></div>
        <div className="calc-effective">
          {findings > 0 ? <>Effective {usd(Math.round(effective))} per finding reviewed</> : <>Move the slider to estimate</>}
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
