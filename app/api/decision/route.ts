import { stripe, getCustomer, readList, writeList, fingerprint as fingerprintOf, recordedVerdict } from "@/lib/stripe";
import { findAv } from "@/lib/data";
import { settleDispute } from "@/lib/disputes";

// AppSec's decision on an agent verdict.
//  - approve: agrees with the agent. If the same finding has an open dispute from an
//    earlier ticket, that dispute is closed in the agent's favour (no refund).
//  - dispute: declines the verdict. This does NOT refund anything. The charge stays
//    until the real outcome shows who was right.
export async function POST(req: Request) {
  try {
    const { customer: customerId, avId, action, reason, reviewer } = await req.json();
    const found = findAv(avId);
    if (!found) return Response.json({ error: "Unknown AV ID" }, { status: 404 });
    const customer = await getCustomer(customerId);
    // The fingerprint and the agent's verdict come from the server's own record,
    // so a client cannot claim the agent said something it did not.
    const fingerprint = fingerprintOf(found.av.ruleId, found.av.file, found.av.code);
    const record = recordedVerdict(customer.metadata, fingerprint);
    if (!record?.verdict) {
      return Response.json({ error: "Review this AV with the agent first." }, { status: 400 });
    }
    const agentVerdict = record.verdict;
    const disputes = readList(customer.metadata, "d"); // entries: fp:F|T:avId

    if (action === "dispute") {
      if (agentVerdict === "needs_human") {
        return Response.json(
          { error: "The agent did not take a position on this AV, so there is nothing to dispute." },
          { status: 400 }
        );
      }
      if (!reason || String(reason).trim().length < 10) {
        return Response.json(
          { error: "A dispute needs a written reason (at least 10 characters). It goes in the audit trail." },
          { status: 400 }
        );
      }
      if (disputes.some((d) => d.startsWith(fingerprint + ":"))) {
        return Response.json({ ok: true, message: "This finding is already disputed." });
      }
      const code = agentVerdict === "false_positive" ? "F" : "T";
      await stripe().customers.update(customerId, {
        metadata: writeList("d", [...disputes, `${fingerprint}:${code}:${avId}`]),
      });
      return Response.json({
        ok: true,
        status: "disputed",
        message: `Disputed by ${reviewer || "AppSec"}: "${reason}". No refund yet. The charge stays until the outcome shows who was right.`,
      });
    }

    if (action === "approve") {
      const open = disputes.find((d) => d.startsWith(fingerprint + ":"));
      if (open) {
        const [, code, originalAv] = open.split(":");
        const agentSaid = code === "F" ? "false_positive" : "true_positive";
        if (agentVerdict === agentSaid) {
          // Declined on one ticket, then followed on another: the agent was right.
          const result = await settleDispute(customerId, fingerprint, originalAv, "agent_right",
            `The same finding was later decided the agent's way on ${avId}.`);
          return Response.json({ ok: true, status: "approved", linkedDispute: result });
        }
      }
      return Response.json({ ok: true, status: "approved", message: "Approved by AppSec." });
    }

    return Response.json({ error: "action must be approve or dispute" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
