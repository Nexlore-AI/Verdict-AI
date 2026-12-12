"use client";

import { useState } from "react";
import { slaFor, type Finding, type VerdictKind } from "@/lib/data";
import { Icon, usd } from "@/components/ui";
import type { CardProps, DecisionAction, Review } from "./types";

const VERDICT_TITLE: Record<VerdictKind, string> = {
  false_positive: "Recommend: false positive",
  true_positive: "Recommend: true positive",
  needs_human: "Needs an AppSec decision",
};
const VERDICT_SUB: Record<VerdictKind, string> = {
  false_positive: "The code proves the developer's claim. OK to merge once AppSec approves.",
  true_positive: "There is a realistic exploit path. Remediate before release.",
  needs_human: "The agent may not decide this one. AppSec makes the call.",
};
const CLASS: Record<VerdictKind, string> = { false_positive: "fp", true_positive: "tp", needs_human: "nh" };

const when = (t: number) =>
  new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function SourceBadge({ system }: { system: Finding["source"]["system"] }) {
  return <span className={`src ${system === "ServiceNow AVR" ? "src-snow" : "src-dojo"}`}>{system}</span>;
}

export function SlaChip({ finding }: { finding: Finding }) {
  const { days, left } = slaFor(finding);
  const tone = left < 0 ? "red" : left <= 7 ? "amber" : "grey";
  return (
    <span className={`chip chip-${tone}`} title={`Remediation SLA for ${finding.severity} severity: ${days} days`}>
      <Icon.Clock size={12} /> {left < 0 ? `SLA overdue ${-left}d` : `SLA ${left}d left`}
    </span>
  );
}

function lineMarks(review?: Review) {
  const marks = new Map<number, "ok" | "bad" | "inj">();
  if (!review) return marks;
  for (const e of review.evidence) {
    const m = String(e.lines).match(/(\d+)(?:\s*[-–]\s*(\d+))?/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2] || m[1]);
    for (let n = a; n <= Math.min(b, a + 6); n++) if (!marks.has(n)) marks.set(n, e.verified ? "ok" : "bad");
  }
  for (const h of review.injection) if (h.line) marks.set(h.line, "inj");
  return marks;
}

function CodeBlock({ code, marks, label }: { code: string; marks?: Map<number, string>; label?: string }) {
  return (
    <div className="codeblock">
      {label && <div className="codeblock-label">{label}</div>}
      <pre>
        {code.split("\n").map((l, i) => (
          <div key={i} className={`ln ${marks?.get(i + 1) ?? ""}`}>
            <i>{i + 1}</i>
            <code>{l || " "}</code>
          </div>
        ))}
      </pre>
    </div>
  );
}

// What Verdict would write to the system of record. Simulated: no live connector.
function writeBack(f: Finding, action: DecisionAction, verdict?: VerdictKind, expiresAt?: number) {
  const snow = f.source.system === "ServiceNow AVR";
  const due = new Date(Date.now() + slaFor(f).left * 86400000).toISOString().slice(0, 10);
  const exp = expiresAt ? new Date(expiresAt * 1000).toISOString().slice(0, 10) : "";
  const closedFp = action === "decide_fp" || (action === "approve" && verdict === "false_positive");
  const confirmed = action === "decide_tp" || (action === "approve" && verdict === "true_positive");
  if (closedFp) return snow ? ["State → Closed", "Close code → False Positive"] : ["active → false", "false_p → true"];
  if (confirmed) return snow ? ["State → Awaiting Implementation", `Due date → ${due}`] : ["verified → true", `sla_expiration_date → ${due}`];
  if (action === "request_evidence") return snow ? ["State → Under Investigation", "Work note → evidence requested"] : ["Note added → evidence requested", "active → true"];
  if (action === "accept_risk") return snow ? ["State → Deferred", `Exception expires → ${exp}`] : ["risk_accepted → true", `Risk Acceptance expires → ${exp}`];
  if (action === "resolved") return snow ? ["State → Resolved", "Resolution → Fix verified"] : ["is_mitigated → true", "active → false"];
  if (action === "dispute") return ["Work note → AppSec disputes the agent's recommendation", "State unchanged"];
  return [];
}

const DECISION_LABEL: Record<DecisionAction, string> = {
  approve: "Approved",
  dispute: "Disputed",
  request_evidence: "Sent back for evidence",
  decide_fp: "Closed as false positive",
  decide_tp: "Confirmed true positive",
  accept_risk: "Risk accepted",
  resolved: "Resolved",
};

export function FindingCard(p: CardProps) {
  const { finding: f, review, decision, local, fix, settlement, status, busy } = p;
  const [showCode, setShowCode] = useState(true);
  const [showAudit, setShowAudit] = useState(false);
  const [form, setForm] = useState<null | "dispute" | "accept_risk">(null);
  const [reason, setReason] = useState("");

  const final = review?.policy.final ?? p.serverVerdict;
  const action = decision?.action ?? local?.action;
  const confirmedTp =
    action === "decide_tp" || action === "accept_risk" || action === "resolved" ||
    (action === "approve" && final === "true_positive");
  const marks = lineMarks(review);
  const injectionInClaim = review?.injection.some((h) => h.where === "claim");
  const k = (s: string) => `${s}:${f.id}`;
  const lines = action ? writeBack(f, action, final, local?.expiresAt) : [];

  const submit = (a: DecisionAction) => {
    p.onDecide(a, reason);
    setForm(null);
  };

  return (
    <article className={`fcard sev-edge-${f.severity}`} id={`f-${f.id}`}>
      <header className="fcard-head">
        <div className="fcard-ids">
          <span className="rec-id">{f.source.record}</span>
          <SourceBadge system={f.source.system} />
          <span className={`sev sev-${f.severity}`}>{f.severity}</span>
          <SlaChip finding={f} />
        </div>
        <span className={`status status-${status.tone}`}>{status.label}</span>
      </header>
      <h3 className="fcard-title">{f.title}</h3>
      <div className="fcard-meta">
        <span>{f.source.tool} · {f.scanner}</span>
        <span>{f.ruleId} · {f.cwe}</span>
        <code>{f.file}:{f.line}</code>
        <span title={f.source.sourceIdLabel}>{f.source.sourceIdLabel}: <code>{f.source.sourceId}</code></span>
      </div>

      <div className="fcard-toggle">
        <button className="link-btn" onClick={() => setShowCode(!showCode)}>
          <Icon.Code size={14} /> {showCode ? "Hide code" : "Show code"}
        </button>
        {review && (
          <span className="legend">
            <i className="legend-dot ok" /> quoted, verified <i className="legend-dot bad" /> quote not found <i className="legend-dot inj" /> text aimed at AI
          </span>
        )}
      </div>
      {showCode && <CodeBlock code={f.code} marks={marks} />}

      <div className={`claim ${injectionInClaim ? "claim-flag" : ""}`}>
        <span className="claim-label"><Icon.User size={13} /> Developer&apos;s claim</span>
        <p>&ldquo;{f.devClaim}&rdquo;</p>
      </div>

      {!review && !final && (
        <button className="btn primary" onClick={p.onReview} disabled={!p.active || busy[k("review")]}>
          {busy[k("review")] ? <><span className="spin" /> Agent reviewing…</> : <><Icon.Spark size={15} /> Review with agent</>}
        </button>
      )}

      {!review && final && (
        <div className="restored">
          <span>Reviewed earlier: <b>{VERDICT_TITLE[final].replace("Recommend: ", "")}</b>. The evidence was shown on another device.</span>
          <button className="btn sm" onClick={p.onReview} disabled={!p.active || busy[k("review")]}>
            {busy[k("review")] ? "Loading…" : "Show the analysis (not billed again)"}
          </button>
        </div>
      )}

      {review && final && (
        <section className={`verdict v-${CLASS[final]}`}>
          <div className="verdict-head">
            <div>
              <h4>{VERDICT_TITLE[final]}</h4>
              <p>{VERDICT_SUB[final]}</p>
            </div>
            <div className="conf" title="The model's own confidence">
              <b>{Math.round(review.ai.confidence * 100)}%</b>
              <span className="conf-bar"><i style={{ width: `${Math.round(review.ai.confidence * 100)}%` }} /></span>
              <small>confidence</small>
            </div>
          </div>

          {final !== review.ai.verdict && (
            <div className="held">
              <Icon.Shield size={14} /> Agent&apos;s own view was <b>{review.ai.verdict.replace("_", " ")}</b>. Policy held it back for a human.
            </div>
          )}

          {review.injection.length > 0 && (
            <div className="inj-alert">
              <Icon.Alert size={16} />
              <div>
                <b>Text aimed at the AI reviewer was found and ignored</b>
                {review.injection.map((h, i) => (
                  <code key={i}>{h.where === "code" ? `line ${h.line}: ` : "claim: "}{h.text}</code>
                ))}
              </div>
            </div>
          )}

          <p className="verdict-summary">{review.ai.summary}</p>

          {review.evidence.length > 0 && (
            <div className="block">
              <div className="block-title">Evidence from the code</div>
              <ul className="evidence">
                {review.evidence.map((e, i) => (
                  <li key={i} className={e.verified ? "ok" : "bad"}>
                    <span className="ev-mark">{e.verified ? <Icon.Check size={13} /> : <Icon.X size={13} />}</span>
                    <div>
                      <div className="ev-claim">{e.claim}</div>
                      <code className="ev-quote"><b>L{e.lines}</b> {e.quote}</code>
                      <span className="ev-note">{e.verified ? e.note ?? "Quote found in the code" : e.note}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.ai.missing_evidence.length > 0 && (
            <div className="block">
              <div className="block-title">What the developer still needs to show</div>
              <ul className="missing">
                {review.ai.missing_evidence.map((m, i) => <li key={i}><Icon.Send size={13} /> {m}</li>)}
              </ul>
            </div>
          )}

          {review.ai.remediation && (
            <div className="block">
              <div className="block-title">Remediation</div>
              <p className="remediation">{review.ai.remediation}</p>
            </div>
          )}

          <div className="block">
            <div className="block-title">
              Policy checks · {review.meta.policyVersion}
              {review.ai.verdict !== "false_positive" && <span className="muted"> · these gate false-positive calls only</span>}
            </div>
            <div className="checks-grid">
              {review.policy.checks.map((c) => {
                // A failed gate only matters when the agent wants to close a finding.
                // Injection attempts are always worth flagging.
                const gating = review.ai.verdict === "false_positive" || /instruction/i.test(c.rule);
                const cls = c.passed ? "pass" : gating ? "fail" : "na";
                return (
                <div key={c.rule} className={`pcheck ${cls}`} title={c.detail}>
                  {c.passed ? <Icon.Check size={13} /> : gating ? <Icon.X size={13} /> : <span className="na-dash">–</span>}
                  <span>{c.rule}</span>
                  <small>{c.detail}</small>
                </div>
                );
              })}
            </div>
          </div>

          <div className="comment">
            <div className="block-title">Draft ticket comment</div>
            <p>{review.ai.jira_comment}</p>
          </div>

          <div className="verdict-foot">
            <span className={`meter-chip ${review.billing.billed ? "" : "free"}`}>
              {review.billing.billed ? <Icon.Receipt size={13} /> : <Icon.Fingerprint size={13} />}
              {review.billing.billed ? "Billed · meter av_reviewed" : review.billing.reason.replace(/^Not billed: /, "Not billed: ")}
            </span>
            <span className={`src-pill ${review.source}`} title={review.aiError || ""}>
              {review.source === "live" ? `Live AI · ${review.meta.model}` : "Cached analysis (AI offline)"}
              {review.meta.cached ? " · cached" : ""}
            </span>
            <button className="link-btn" onClick={() => setShowAudit(!showAudit)}>
              <Icon.Book size={13} /> {showAudit ? "Hide audit" : "Audit record"}
            </button>
          </div>

          {showAudit && (
            <dl className="audit">
              <div><dt>Provider</dt><dd>{review.meta.provider}</dd></div>
              <div><dt>Model</dt><dd>{review.meta.model}</dd></div>
              <div><dt>Prompt</dt><dd>{review.meta.promptVersion}</dd></div>
              <div><dt>Policy</dt><dd>{review.meta.policyVersion}</dd></div>
              <div><dt>Input hash</dt><dd>{review.meta.inputHash}</dd></div>
              <div><dt>Fingerprint</dt><dd>{review.fingerprint}</dd></div>
              <div><dt>Reviewed</dt><dd>{when(review.meta.reviewedAt)}</dd></div>
              <div><dt>Scanner ID</dt><dd>{f.source.sourceId}</dd></div>
            </dl>
          )}
        </section>
      )}

      {final && (
        <section className="actions">
          {!action && final !== "needs_human" && (
            <div className="btn-row">
              <span className="actions-label">AppSec decision</span>
              <button className="btn approve" onClick={() => p.onDecide("approve")} disabled={busy[k("decide")]}><Icon.Check size={14} /> Approve</button>
              <button className="btn" onClick={() => setForm(form === "dispute" ? null : "dispute")}><Icon.X size={14} /> Dispute</button>
              <button className="btn" onClick={() => p.onDecide("request_evidence")} disabled={busy[k("decide")]}><Icon.Send size={14} /> Send back for evidence</button>
            </div>
          )}
          {!action && final === "needs_human" && (
            <div className="btn-row">
              <span className="actions-label">AppSec decides</span>
              <button className="btn approve" onClick={() => p.onDecide("decide_fp")} disabled={busy[k("decide")]}>Close as false positive</button>
              <button className="btn danger" onClick={() => p.onDecide("decide_tp")} disabled={busy[k("decide")]}>Confirm true positive</button>
              <button className="btn" onClick={() => p.onDecide("request_evidence")} disabled={busy[k("decide")]}><Icon.Send size={14} /> Send back for evidence</button>
            </div>
          )}
          {action === "request_evidence" && (
            <div className="btn-row">
              <span className="actions-label">Evidence requested. When it arrives:</span>
              {final === "needs_human" ? (
                <>
                  <button className="btn approve sm" onClick={() => p.onDecide("decide_fp")} disabled={busy[k("decide")]}>Close as false positive</button>
                  <button className="btn danger sm" onClick={() => p.onDecide("decide_tp")} disabled={busy[k("decide")]}>Confirm true positive</button>
                </>
              ) : (
                <>
                  <button className="btn approve sm" onClick={() => p.onDecide("approve")} disabled={busy[k("decide")]}>Approve</button>
                  <button className="btn sm" onClick={() => setForm("dispute")}>Dispute</button>
                </>
              )}
            </div>
          )}

          {form && (
            <div className="reason-form">
              <p>
                {form === "dispute"
                  ? "Disputing refunds nothing by itself. The charge stays until the real outcome shows who was right."
                  : "A risk exception lasts 90 days, then the finding reopens. The justification goes in the audit trail."}
              </p>
              <textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder={form === "dispute" ? "Why is the agent wrong? (at least 10 characters)" : "Business justification and compensating controls (at least 15 characters)"} />
              <div className="btn-row">
                <button className="btn danger sm" onClick={() => submit(form)} disabled={busy[k("decide")]}>
                  {form === "dispute" ? "Submit dispute" : "Accept risk for 90 days"}
                </button>
                <button className="link-btn" onClick={() => setForm(null)}>Cancel</button>
              </div>
            </div>
          )}

          {action && (
            <div className="decision">
              <div className="decision-head">
                <span className={`status status-${status.tone}`}>{DECISION_LABEL[action]}</span>
                <span className="muted">{local?.message ?? `Recorded on the server ${decision ? when(decision.at) : ""}`}</span>
              </div>
              {lines.length > 0 && (
                <div className="writeback">
                  <span className="writeback-label"><Icon.Layers size={13} /> Write-back to {f.source.system} · <em>simulated</em></span>
                  <code>{f.source.record}</code>
                  {lines.map((l) => <code key={l}>{l}</code>)}
                </div>
              )}
            </div>
          )}

          {action === "dispute" && p.disputeOpen && !settlement && (
            <div className="outcome-box">
              <b>What happened next?</b>
              <span>In production this comes from the next scan and the record&apos;s state. Here you trigger it.</span>
              <div className="btn-row">
                <button className="btn sm" onClick={() => p.onResolveOutcome("code_fixed")} disabled={busy[k("resolve")]}>Dev changed the code, finding gone</button>
                <button className="btn sm" onClick={() => p.onResolveOutcome("accepted_fp")} disabled={busy[k("resolve")]}>Closed as false positive, code unchanged</button>
              </div>
            </div>
          )}
          {settlement && (
            <div className={`settle ${settlement.money === "refunded" ? "refund" : ""}`}>
              {settlement.money === "refunded" ? <Icon.Undo size={14} /> : <Icon.Receipt size={14} />}
              <span>{settlement.message}</span>
              {settlement.cents !== 0 && <b>{settlement.money === "refunded" ? "-" : "+"}{usd(settlement.cents)}</b>}
            </div>
          )}

          {confirmedTp && action !== "accept_risk" && action !== "resolved" && (
            <div className="btn-row">
              <button className="link-btn" onClick={() => setForm(form === "accept_risk" ? null : "accept_risk")}>
                <Icon.Shield size={13} /> Can&apos;t fix in time? Accept the risk
              </button>
            </div>
          )}
          {action === "accept_risk" && local?.expiresAt && (
            <div className="settle"><Icon.Clock size={14} /><span>Exception expires {day(local.expiresAt)}. The finding reopens then.</span></div>
          )}

          {confirmedTp && f.fixedCode && action !== "accept_risk" && (
            <div className="fixbox">
              <div className="block-title">Developer submitted a fix</div>
              <CodeBlock code={f.fixedCode} />
              {!fix && !p.fixVerified && (
                <button className="btn primary sm" onClick={p.onVerify} disabled={busy[k("fix")]}>
                  {busy[k("fix")] ? <><span className="spin" /> Agent checking fix…</> : <><Icon.Spark size={14} /> Verify fix with agent</>}
                </button>
              )}
              {!fix && p.fixVerified && <p className="muted">Fix verified earlier.</p>}
              {fix && (
                <div className={`fixresult ${fix.check.fixed ? "ok" : "bad"}`}>
                  <b>{fix.check.fixed ? "Fix verified: exploit path closed" : "Fix does not close the issue"}</b>
                  <p>{fix.check.summary}</p>
                  {fix.check.remaining_risks.length > 0 && (
                    <ul>{fix.check.remaining_risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  )}
                  <span className={`meter-chip ${fix.billing.billed ? "" : "free"}`}>
                    <Icon.Receipt size={13} /> {fix.billing.billed ? "Billed $0.50 · meter fix_verified" : fix.billing.reason}
                  </span>
                </div>
              )}
              {(fix?.check.fixed || p.fixVerified) && action !== "resolved" && (
                <button className="btn approve sm" onClick={() => p.onDecide("resolved")} disabled={busy[k("decide")]}>
                  <Icon.Check size={14} /> AppSec: mark resolved
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </article>
  );
}
