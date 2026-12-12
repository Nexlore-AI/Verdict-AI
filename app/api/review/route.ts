import { stripe, getCustomer, fingerprint, readList, writeList, verdictCode, METERS } from "@/lib/stripe";
import { findFinding } from "@/lib/data";
import { reviewFinding, applyPolicy } from "@/lib/ai";

// The agent reviews one finding. Each new finding is billed once through the meter;
// a finding re-reported under a new record ID (new AVIT, new scanner ID) is never billed again.
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const customerId: string = body.customer;
    const findingId: string = body.findingId ?? body.avId;
    const found = findFinding(findingId);
    if (!found) return Response.json({ error: "Unknown finding" }, { status: 404 });
    const { finding } = found;

    const customer = await getCustomer(customerId);
    if (customer.metadata.status !== "active") {
      return Response.json(
        { error: "Subscription not active yet. Waiting for Stripe's checkout webhook." },
        { status: 402 }
      );
    }

    const fp = fingerprint(finding.ruleId, finding.file, finding.code);
    const review = await reviewFinding(finding, fp);
    const policy = applyPolicy(finding, review);

    // Never bill the same finding twice
    const billed = readList(customer.metadata, "b");
    const firstSeen = billed.find((e) => e.startsWith(fp + ":"));
    let billing: { billed: boolean; reason: string; firstSeenAs?: string };

    if (firstSeen) {
      const original = firstSeen.split(":")[1];
      billing = {
        billed: false,
        firstSeenAs: original,
        reason:
          original === finding.id
            ? `Not billed: ${finding.id} was already billed once.`
            : `Not billed: same finding (fingerprint ${fp}) was already billed as ${original}.`,
      };
    } else {
      await stripe().billing.meterEvents.create({
        event_name: METERS.avReviewed.event_name,
        identifier: `${customerId}_${fp}`,
        payload: { stripe_customer_id: customerId, value: "1" },
      });
      await stripe().customers.update(customerId, {
        metadata: writeList("b", [...billed, `${fp}:${finding.id}:${verdictCode(policy.final)}`]),
      });
      billing = { billed: true, reason: `Billed 1 finding review to meter '${METERS.avReviewed.event_name}'.` };
    }

    return Response.json({
      findingId: finding.id,
      fingerprint: fp,
      ai: review.ai,
      evidence: review.evidence,
      injection: review.injection,
      meta: review.meta,
      policy,
      source: review.source,
      aiError: review.error,
      billing,
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
