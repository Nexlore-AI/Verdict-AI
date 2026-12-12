"use client";

import { useState } from "react";

const FLOW = `Release  ->  Scans (SAST, open-source, secrets)  ->  Vulnerability ticket with AV IDs
                                                          |
                                     Dev team: "these are false positives"
                                                          |
                               VERDICT AGENT reviews every AV ID   <- $1.00 per AV ID
                     +--------------------+--------------------+
               False positive        True positive        Not sure
            evidence pack, cites      exploit + exact       goes straight
               the code lines           fix steps           to a human
                     +--------------------+--------------------+
                         AppSec engineer approves or disputes (always a human)
                                                          |
                         Dev fixes a true positive -> agent verifies the fix   <- $0.50
                                                          |
             Month end: Stripe totals the meters, invoices and charges automatically`;

export default function Landing() {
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
    <main className="landing">
      <div className="logo" style={{ marginBottom: 32 }}>
        Ver<span>dict</span>
      </div>

      <section className="hero">
        <span className="pill">For AppSec teams at banks, fintechs and software companies</span>
        <h1 style={{ marginTop: 14 }}>
          Your scanners flag thousands of findings. Most are false positives. Stop triaging them by hand.
        </h1>
        <p className="lead">
          When developers say &ldquo;that&rsquo;s a false positive&rdquo;, Verdict checks the claim against the
          actual code and prepares the case with evidence. Your AppSec engineer approves it in two minutes
          instead of forty-five. A human always makes the call.
        </p>
      </section>

      <div className="grid3">
        <div className="card">
          <h3>Pay per AV ID, not per seat</h3>
          <p className="muted">
            Billed for each finding the agent reviews. A finding the scanner re-reports under a new AV ID is
            never billed twice.
          </p>
        </div>
        <div className="card">
          <h3>Refunds when we are proven wrong</h3>
          <p className="muted">
            If the real outcome shows the agent was wrong (the code had to be fixed, or the finding really was
            harmless), that review is refunded automatically. Clicking &ldquo;decline&rdquo; alone refunds nothing.
          </p>
        </div>
        <div className="card">
          <h3>Rules the agent cannot break</h3>
          <p className="muted">
            No evidence, no false-positive verdict. High and critical findings always go to a human. The agent
            never closes a ticket.
          </p>
        </div>
      </div>

      <h2>Where it fits</h2>
      <div className="flow">{FLOW}</div>

      <div className="grid3" style={{ gridTemplateColumns: "1.2fr 1fr" }}>
        <div className="card">
          <h3>Pricing</h3>
          <table className="pricing">
            <tbody>
              <tr><th>Platform</th><td>$99 / month</td></tr>
              <tr><th>AV ID reviewed</th><td>$1.00 each for the first 1,000, then $0.60, then $0.40 after 5,000</td></tr>
              <tr><th>Fix verified</th><td>$0.50 each</td></tr>
            </tbody>
          </table>
          <p className="muted small" style={{ marginTop: 10 }}>
            Example: 1,500 AV IDs and 300 fix checks in a month = $99 + $1,300 + $150 = $1,549.
            Self-hosted for regulated customers: the agent runs in your network on your own AI model, and
            only usage counts reach our billing.
          </p>
        </div>
        <div className="card">
          <h3>Start your workspace</h3>
          <form className="signup" onSubmit={start}>
            <input className="input" placeholder="Work email" type="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} />
            <input className="input" placeholder="Company" required value={company}
              onChange={(e) => setCompany(e.target.value)} />
            <button className="btn primary" disabled={busy}>
              {busy ? "Opening Stripe Checkout..." : "Subscribe with Stripe Checkout"}
            </button>
            {error && <div className="pill red" style={{ textTransform: "none" }}>{error}</div>}
            <p className="muted small">Test mode: use card 4242 4242 4242 4242, any future date, any CVC.</p>
          </form>
        </div>
      </div>
    </main>
  );
}
