import { stripe, getCustomer, fingerprint, readList, writeList, verdictCode, METERS } from "@/lib/stripe";
import { findAv } from "@/lib/data";
import { reviewFinding, applyPolicy } from "@/lib/ai";

// The agent reviews one AV ID. Each new finding is billed once through the
// av_reviewed meter; a finding re-reported under a new AV ID is never billed again.
export async function POST(req: Request) {
  try {
    const { customer: customerId, avId } = await req.json();
    const found = findAv(avId);
    if (!found) return Response.json({ error: "Unknown AV ID" }, { status: 404 });
    const { av } = found;

    const customer = await getCustomer(customerId);
    if (customer.metadata.status !== "active") {
      return Response.json(
        { error: "Subscription not active yet. Waiting for Stripe's checkout webhook." },
        { status: 402 }
      );
    }

    const { ai, source, error } = await reviewFinding(av);
    const policy = applyPolicy(av, ai);
    const fp = fingerprint(av.ruleId, av.file, av.code);

    // Never bill the same finding twice
    const billed = readList(customer.metadata, "b");
    const firstSeen = billed.find((e) => e.startsWith(fp + ":"));
    let billing: { billed: boolean; reason: string };

    if (firstSeen) {
      const originalAv = firstSeen.split(":")[1];
      billing = {
        billed: false,
        reason: `Not billed: same finding (fingerprint ${fp}) was already billed as ${originalAv}.`,
      };
    } else {
      await stripe().billing.meterEvents.create({
        event_name: METERS.avReviewed.event_name,
        identifier: `${customerId}_${fp}`,
        payload: { stripe_customer_id: customerId, value: "1" },
      });
      await stripe().customers.update(customerId, {
        metadata: writeList("b", [...billed, `${fp}:${av.id}:${verdictCode(policy.final)}`]),
      });
      billing = { billed: true, reason: `Billed 1 AV review to meter '${METERS.avReviewed.event_name}'.` };
    }

    return Response.json({ avId, fingerprint: fp, ai, policy, source, aiError: error, billing });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
