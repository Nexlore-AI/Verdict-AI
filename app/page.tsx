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
      <header className="landing-header">
        <a className="logo" href="/" aria-label="Verdict home">Ver<span>dict</span></a>
        <nav className="landing-nav" aria-label="Main navigation">
          <a href="#workflow">Workflow</a>
          <a href="#pricing">Pricing</a>
          <a className="landing-nav-cta" href="#start-workspace">Open sandbox <span aria-hidden="true">&rarr;</span></a>
        </nav>
      </header>

      <section className="hero hero-grid">
        <div className="hero-copy">
          <div className="hero-kicker"><span className="hero-status-dot" />HACKATHON DEMO <span>/</span> STRIPE SANDBOX</div>
          <h1>Security findings, settled with evidence.</h1>
          <p className="lead">
            Verdict checks disputed findings against the code, prepares an evidence-backed recommendation,
            and leaves the final call with AppSec.
          </p>
          <div className="hero-actions">
            <a className="btn primary" href="#start-workspace">Start a test workspace <span aria-hidden="true">&rarr;</span></a>
            <a className="btn secondary" href="#workflow">Explore the workflow</a>
          </div>
          <div className="hero-footnotes">
            <span>Human-approved</span>
            <span>Fingerprint deduplication</span>
            <span>Test billing only</span>
          </div>
        </div>

        <aside className="sample-case" aria-label="Synthetic sample review">
          <div className="sample-case-top">
            <span className="sample-case-label"><span className="sample-case-dot" />SAMPLE REVIEW</span>
            <span className="sample-case-source">SAST / AV-10421</span>
          </div>
          <div className="sample-case-heading">
            <div>
              <span className="sample-case-rule">CWE-89 · MEDIUM</span>
              <h2>SQL injection risk</h2>
            </div>
            <span className="sample-case-state">Review ready</span>
          </div>
          <div className="sample-case-code">
            <span>ALLOWLIST CHECK</span>
            <code>SORTABLE.includes(sortBy)</code>
            <span>BOUND PARAMETER</span>
            <code>WHERE merchant_id = $1</code>
          </div>
          <div className="sample-case-verdict">
            <div>
              <span>Cached sample analysis</span>
              <strong>Recommend: false positive</strong>
            </div>
            <b>93%</b>
          </div>
          <div className="sample-case-footer">
            <span>Evidence cites the relevant code lines.</span>
            <span>AppSec decides</span>
          </div>
        </aside>
      </section>

      <section className="feature-grid" aria-label="Verdict safeguards">
        <div className="card">
          <span className="feature-index">01 / BILLING</span>
          <h3>Pay per finding</h3>
          <p className="muted">
            Billed for each finding the agent reviews. A finding the scanner re-reports under a new AV ID is
            never billed twice.
          </p>
        </div>
        <div className="card">
          <span className="feature-index">02 / OUTCOMES</span>
          <h3>Refunds follow outcomes</h3>
          <p className="muted">
            If the real outcome shows the agent was wrong (the code had to be fixed, or the finding really was
            harmless), that review is refunded automatically. Clicking &ldquo;decline&rdquo; alone refunds nothing.
          </p>
        </div>
        <div className="card">
          <span className="feature-index">03 / SAFETY</span>
          <h3>Human judgment stays in control</h3>
          <p className="muted">
            No evidence, no false-positive verdict. High and critical findings always go to a human. The agent
            never closes a ticket.
          </p>
        </div>
      </section>

      <section className="workflow" id="workflow" aria-label="Where Verdict fits">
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

      <section className="pricing-grid" id="pricing">
        <div className="card pricing-card">
          <span className="feature-index">STRAIGHTFORWARD USAGE PRICING</span>
          <h2>Pricing</h2>
          <table className="pricing">
            <tbody>
              <tr><th>Platform</th><td>$99 / month</td></tr>
              <tr><th>AV ID reviewed</th><td>$1.00 each for the first 1,000, then $0.60, then $0.40 after 5,000</td></tr>
              <tr><th>Fix verified</th><td>$0.50 each</td></tr>
            </tbody>
          </table>
          <p className="muted small" style={{ marginTop: 10 }}>
            Example: 1,500 AV IDs and 300 fix checks in a month = $99 + $1,300 + $150 = $1,549.
            The hackathon demo uses synthetic findings and Stripe test mode; no real payments are taken.
          </p>
        </div>
        <div className="card signup-card" id="start-workspace">
          <span className="feature-index">SANDBOX ACCESS</span>
          <h2>Start your workspace</h2>
          <p className="muted">Create a test subscription and open the sample AppSec console.</p>
          <form className="signup" onSubmit={start}>
            <input className="input" placeholder="Work email" type="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} />
            <input className="input" placeholder="Company" required value={company}
              onChange={(e) => setCompany(e.target.value)} />
            <button className="btn primary" disabled={busy}>
              {busy ? "Opening Stripe Checkout..." : "Subscribe with Stripe Checkout"}
            </button>
            {error && <div className="pill red" style={{ textTransform: "none" }}>{error}</div>}
            <p className="muted small">Sandbox only: use card 4242 4242 4242 4242, any future date, any CVC.</p>
          </form>
        </div>
      </section>
    </main>
  );
}
