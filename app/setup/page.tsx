"use client";

import { useEffect, useState } from "react";
import { Icon, Logo } from "@/components/ui";

export default function Setup() {
  const [token, setToken] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ log?: string[]; webhookSecret?: string | null; error?: string } | null>(null);

  useEffect(() => {
    setWebhookUrl(`${window.location.origin}/api/webhook`);
  }, []);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, webhookUrl }),
    });
    setResult(await res.json());
    setBusy(false);
  }

  return (
    <main className="setup">
      <a href="/"><Logo /></a>
      <h1>Stripe setup</h1>
      <p>
        Run once per Stripe sandbox. Creates the two meters, the three products and prices, and the webhook endpoint.
        Safe to run again: it renames in place and never duplicates.
      </p>
      <form className="setup-card" onSubmit={run}>
        <label className="field">
          <span>Setup token (the SETUP_TOKEN environment variable)</span>
          <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
        </label>
        <label className="field">
          <span>Webhook URL (leave as is on your deployed site)</span>
          <input className="input" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
        </label>
        <button className="btn primary" disabled={busy || !token}>
          {busy ? <><span className="spin" /> Setting up…</> : "Set up Stripe"}
        </button>
      </form>
      {result && (
        <div className="setup-card">
          {result.error && <div className="form-error">{result.error}</div>}
          <ul className="setup-log">
            {result.log?.map((l) => <li key={l}><Icon.Check size={14} /> {l}</li>)}
          </ul>
          {result.webhookSecret && (
            <div className="secret">
              <strong>Webhook signing secret (shown once)</strong>
              <pre>{result.webhookSecret}</pre>
              <span>Add it as the <code>STRIPE_WEBHOOK_SECRET</code> environment variable in Vercel, then redeploy.</span>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
