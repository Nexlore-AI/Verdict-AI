import { getCustomer, readList } from "@/lib/stripe";
import { settleDispute } from "@/lib/disputes";

// The real outcome of a disputed finding, as seen on the next scan / ticket update.
//   code_fixed  : the developer changed the flagged code and the finding disappeared -> it was real
//   accepted_fp : the finding was closed as a false positive and the code is unchanged -> it was not real
// In production these signals come from the scanner feed and the system of record; in the demo you trigger them.
export async function POST(req: Request) {
  try {
    const { customer: customerId, fingerprint, outcome } = await req.json();
    if (!["code_fixed", "accepted_fp"].includes(outcome)) {
      return Response.json({ error: "outcome must be code_fixed or accepted_fp" }, { status: 400 });
    }
    const customer = await getCustomer(customerId);
    const open = readList(customer.metadata, "d").find((d) => d.startsWith(fingerprint + ":"));
    if (!open) return Response.json({ error: "No open dispute for this finding" }, { status: 404 });

    const [, code, findingId] = open.split(":");
    const agentSaid = code === "F" ? "false_positive" : "true_positive";
    const truth = outcome === "code_fixed" ? "true_positive" : "false_positive";
    const result = agentSaid === truth ? "agent_right" : "agent_wrong";
    const detail =
      outcome === "code_fixed"
        ? "The developer changed the code and the finding disappeared, so it was a real issue."
        : "The finding was closed as a false positive with the code unchanged, so it was not a real issue.";

    const settlement = await settleDispute(customerId, fingerprint, findingId, result, detail);
    return Response.json({ ok: true, settlement });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
