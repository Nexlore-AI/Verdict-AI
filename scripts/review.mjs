#!/usr/bin/env node
// Test case: send one finding to the running server's review API and print what happened.
// Usage: VERDICT_CUSTOMER=cus_... node scripts/review.mjs DD-8820
// Optional: VERDICT_URL (default http://localhost:3000)
import { createRequire } from "module";

const findingId = process.argv[2] || "DD-8820";
const base = process.env.VERDICT_URL || "http://localhost:3000";
const customer = process.env.VERDICT_CUSTOMER;
if (!customer) {
  console.error("Set VERDICT_CUSTOMER to an active test customer (cus_...).");
  process.exit(1);
}

// Show the test case itself from the demo data (sample code written for this demo).
let av = null;
try {
  const require = createRequire(import.meta.url);
  const ts = require("fs").readFileSync(new URL("../lib/data.ts", import.meta.url), "utf8");
  const i = ts.indexOf(`id: "${findingId}"`);
  if (i > 0) {
    const pick = (k) => (ts.slice(i).match(new RegExp(`${k}: "([^"]+)"`)) || [])[1];
    av = { title: pick("title"), severity: pick("severity"), scanner: pick("scanner"), devClaim: pick("devClaim") };
  }
} catch {}

const pad = (s) => s.padEnd(15) + ": ";
console.log(`Test case      : ${findingId}${av ? ` · ${av.title} (${av.severity}, ${av.scanner})` : ""}`);
if (av?.devClaim) console.log(pad("Dev claim") + `"${av.devClaim}"`);
console.log(`→ POST ${base}/api/review`);

const t0 = Date.now();
const res = await fetch(`${base}/api/review`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ customer, findingId }),
});
const r = await res.json();
if (!res.ok) {
  console.log(pad("Error") + (r.error || res.status));
  process.exit(1);
}
const ai = r.ai;
console.log(pad(r.source === "live" ? "Gemini verdict" : "Cached verdict") + `${ai.verdict}  (confidence ${Math.round(ai.confidence * 100)}%)`);
for (const e of r.evidence.slice(0, 2)) console.log(pad("Evidence") + `${e.verified ? "✓" : "✗"} L${e.lines} ${e.claim}`);
for (const h of r.injection) console.log(pad("Injection") + `${h.where === "code" ? "line " + h.line : "claim"}: ${h.text.slice(0, 70)}`);
console.log(pad("Policy result") + r.policy.final);
for (const n of r.policy.notes.slice(0, 1)) console.log(" ".repeat(17) + n);
console.log(pad("Fingerprint") + r.fingerprint);
console.log(pad("Audit") + `${r.meta.model} · ${r.meta.promptVersion} · ${r.meta.policyVersion}`);
console.log(pad("Stripe meter") + (r.billing.billed ? "billed 1 → av_reviewed" : `not billed (${r.billing.reason.replace(/^Not billed: /, "")})`));
console.log(pad("Time") + ((Date.now() - t0) / 1000).toFixed(1) + "s");
