"use client";

import { useEffect, useState } from "react";

export default function Setup() {
  const [token, setToken] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ log?: string[]; webhookSecret?: string | null; error?: string } | null>(null);

  useEffect(() => {
    setWebhookUrl(`${window.location.origin}/api/webhook`);
  }, []);

  async function run() {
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
    <main className="landing" style={{ maxWidth: 720 }}>
      <div className="logo">Ver<span>dict</span> setup</div>
      <p className="muted">
        Run once. Creates the two meters, the product and its three prices, and the webhook endpoint in your
        Stripe sandbox. Safe to run again.
      </p>
      <div className="signup" style={{ maxWidth: "100%" }}>
        <label className="small muted">Setup token (the SETUP_TOKEN environment variable)</label>
        <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
        <label className="small muted">Webhook URL (leave as is when running on your deployed site)</label>
        <input className="input" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
        <button className="btn primary" onClick={run} disabled={busy || !token}>
          {busy ? "Setting up..." : "Set up Stripe"}
        </button>
      </div>
      {result && (
        <div className="card" style={{ marginTop: 20 }}>
          {result.error && <p className="pill red" style={{ textTransform: "none" }}>{result.error}</p>}
          <ul>{result.log?.map((l) => <li key={l}>{l}</li>)}</ul>
          {result.webhookSecret && (
            <div className="box">
              <strong>Webhook signing secret (shown once):</strong>
              <pre className="code">{result.webhookSecret}</pre>
              Add it as the <code>STRIPE_WEBHOOK_SECRET</code> environment variable, then redeploy.
            </div>
          )}
        </div>
      )}
    </main>
  );
}
