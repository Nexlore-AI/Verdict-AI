"use client";

import { useState } from "react";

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

      <section className="workflow" aria-label="Where Verdict fits">
        <div className="workflow-caption">FROM RELEASE SIGNAL TO VERIFIED OUTCOME</div>
        <h2>Where Verdict fits</h2>

        <div className="workflow-path" aria-label="Release scans create vulnerability tickets">
          <article className="workflow-card">
            <span className="workflow-index">01 / RELEASE</span>
            <h3>Ship a release</h3>
            <p>Changes move through the team&apos;s normal release cycle.</p>
          </article>
          <span className="workflow-arrow" aria-hidden="true" />
          <article className="workflow-card">
            <span className="workflow-index">02 / SCAN</span>
            <h3>Scanners find risk</h3>
            <p>SAST, open-source, and secrets scanners report findings.</p>
          </article>
          <span className="workflow-arrow" aria-hidden="true" />
          <article className="workflow-card">
            <span className="workflow-index">03 / TICKET</span>
            <h3>AV IDs reach AppSec</h3>
            <p>Findings arrive with code references and a developer claim.</p>
          </article>
        </div>

        <div className="workflow-challenge">
          <span>DEVELOPER CLAIM</span>
          <strong>&ldquo;These findings are false positives.&rdquo;</strong>
        </div>

        <div className="workflow-agent">
          <div>
            <span className="workflow-agent-label">VERDICT AGENT</span>
            <h3>Evidence-led review for every AV ID</h3>
            <p>Checks the finding against the code, available evidence, and safety policy.</p>
          </div>
          <div className="workflow-price"><strong>$1.00</strong><span>per AV ID reviewed</span></div>
        </div>

        <div className="workflow-branches" aria-label="Possible review outcomes">
          <article className="workflow-result result-false-positive">
            <span className="workflow-index">OUTCOME 01</span>
            <h3>False positive</h3>
            <p>Evidence pack cites the relevant code lines and supports the recommendation.</p>
          </article>
          <article className="workflow-result result-true-positive">
            <span className="workflow-index">OUTCOME 02</span>
            <h3>True positive</h3>
            <p>Explains the risk and gives focused remediation steps for the developer.</p>
          </article>
          <article className="workflow-result result-human">
            <span className="workflow-index">OUTCOME 03</span>
            <h3>Needs a human</h3>
            <p>Uncertain cases and all high or critical findings stay with AppSec.</p>
          </article>
        </div>

        <div className="workflow-human">
          <span className="workflow-human-label">HUMAN DECISION</span>
          <div>
            <h3>AppSec approves or disputes</h3>
            <p>The agent recommends. A person makes the call and tickets are never auto-closed.</p>
          </div>
        </div>

        <div className="workflow-path workflow-endpath" aria-label="Fix verification and billing">
          <article className="workflow-card workflow-fix-card">
            <span className="workflow-index">04 / VERIFY</span>
            <h3>Verify the fix</h3>
            <p>After a true positive is fixed, the agent checks the submitted change.</p>
            <span className="workflow-inline-price">$0.50 per fix verified</span>
          </article>
          <span className="workflow-arrow" aria-hidden="true" />
          <article className="workflow-card workflow-billing-card">
            <span className="workflow-index">05 / BILLING</span>
            <h3>Stripe closes the month</h3>
            <p>Usage meters roll into an invoice at the end of the billing period.</p>
          </article>
        </div>
      </section>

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
