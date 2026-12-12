import {
  stripe, getCustomer, readList, writeList, readDecisions, recordDecision,
  fingerprint as fingerprintOf, recordedVerdict, type DecisionAction,
} from "@/lib/stripe";
import { findFinding } from "@/lib/data";
import { settleDispute } from "@/lib/disputes";

const RISK_DAYS = 90;

// AppSec's decision on a finding, recorded on the server for the audit trail.
//  - approve:          agrees with the agent. If the same finding has an open dispute from an
//                      earlier ticket, that dispute is closed in the agent's favour (no refund).
//  - dispute:          declines the verdict. Refunds nothing: the charge stays until the real
//                      outcome shows who was right.
//  - request_evidence: sends the case back to the developer with the agent's list of missing evidence.
//  - decide_fp/tp:     AppSec's own classification when the agent left the decision to a human.
//  - accept_risk:      a true positive that can't be fixed in time is accepted with a justification
//                      and a 90-day expiry (a risk exception).
//  - resolved:         closes a true positive after the agent verified the fix.
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const customerId: string = body.customer;
    const action: DecisionAction = body.action;
    const reason: string = String(body.reason ?? "").trim();
    const reviewer: string = String(body.reviewer ?? "AppSec engineer").slice(0, 60);
    const found = findFinding(body.findingId ?? body.avId);
    if (!found) return Response.json({ error: "Unknown finding" }, { status: 404 });
    const { finding } = found;
    const id = finding.id;

    const customer = await getCustomer(customerId);
    // The fingerprint and the agent's verdict come from the server's own record,
    // so a client cannot claim the agent said something it did not.
    const fp = fingerprintOf(finding.ruleId, finding.file, finding.code);
    const record = recordedVerdict(customer.metadata, fp);
    if (!record?.verdict) {
      return Response.json({ error: "Review this finding with the agent first." }, { status: 400 });
    }
    const agentVerdict = record.verdict;
    const previous = readDecisions(customer.metadata).find((d) => d.findingId === id);
    const disputes = readList(customer.metadata, "d"); // entries: fp:F|T:findingId
    const save = (meta: Record<string, string>) =>
      stripe().customers.update(customerId, { metadata: { ...meta, ...recordDecision({ ...customer.metadata, ...meta }, id, action) } });
    const needsReason = (min = 10) =>
      reason.length < min
        ? Response.json({ error: `A written reason is required (at least ${min} characters). It goes in the audit trail.` }, { status: 400 })
        : null;

    switch (action) {
      case "dispute": {
        if (agentVerdict === "needs_human") {
          return Response.json({ error: "The agent took no position on this finding, so there is nothing to dispute." }, { status: 400 });
        }
        const r = needsReason();
        if (r) return r;
        if (disputes.some((d) => d.startsWith(fp + ":"))) {
          return Response.json({ ok: true, status: "disputed", message: "This finding is already disputed." });
        }
        const code = agentVerdict === "false_positive" ? "F" : "T";
        await save(writeList("d", [...disputes, `${fp}:${code}:${id}`]));
        return Response.json({
          ok: true, status: "disputed",
          message: `Disputed by ${reviewer}: "${reason}". No refund yet. The charge stays until the outcome shows who was right.`,
        });
      }

      case "approve": {
        if (agentVerdict === "needs_human") {
          return Response.json({ error: "The agent left this to a human. Classify it as a false or true positive instead." }, { status: 400 });
        }
        await save({});
        const open = disputes.find((d) => d.startsWith(fp + ":"));
        if (open) {
          const [, code, original] = open.split(":");
          const agentSaid = code === "F" ? "false_positive" : "true_positive";
          if (agentVerdict === agentSaid && original !== id) {
            // Declined on one ticket, then followed on another: the agent was right.
            const linkedDispute = await settleDispute(customerId, fp, original, "agent_right",
              `The same finding was later decided the agent's way on ${id}.`);
            return Response.json({ ok: true, status: "approved", message: `Approved by ${reviewer}.`, linkedDispute });
          }
        }
        return Response.json({ ok: true, status: "approved", message: `Approved by ${reviewer}.` });
      }

      case "request_evidence": {
        await save({});
        return Response.json({
          ok: true, status: "evidence_requested",
          message: `Sent back to the developer by ${reviewer} with the agent's list of missing evidence.`,
        });
      }

      case "decide_fp":
      case "decide_tp": {
        if (agentVerdict !== "needs_human") {
          return Response.json({ error: "The agent made a recommendation here. Approve or dispute it instead." }, { status: 400 });
        }
        await save({});
        return Response.json({
          ok: true, status: action === "decide_fp" ? "closed_fp" : "confirmed_tp",
          message: `${reviewer} classified it as a ${action === "decide_fp" ? "false positive" : "true positive"}. Recorded for the audit trail.`,
        });
      }

      case "accept_risk": {
        const confirmedTp =
          (agentVerdict === "true_positive" && previous?.action === "approve") || previous?.action === "decide_tp";
        if (!confirmedTp) {
          return Response.json({ error: "Only a confirmed true positive can be risk-accepted." }, { status: 400 });
        }
        const r = needsReason(15);
        if (r) return r;
        await save({});
        const expiresAt = Math.floor(Date.now() / 1000) + RISK_DAYS * 86400;
        return Response.json({
          ok: true, status: "risk_accepted", expiresAt,
          message: `Risk accepted by ${reviewer} until ${new Date(expiresAt * 1000).toISOString().slice(0, 10)}: "${reason}". It reopens automatically when the exception expires.`,
        });
      }

      case "resolved": {
        if (!readList(customer.metadata, "v").includes(fp)) {
          return Response.json({ error: "Verify the fix with the agent before resolving." }, { status: 400 });
        }
        await save({});
        return Response.json({ ok: true, status: "resolved", message: `Resolved by ${reviewer} after the fix was verified.` });
      }

      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
