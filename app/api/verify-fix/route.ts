import { stripe, getCustomer, fingerprint, readList, writeList, METERS } from "@/lib/stripe";
import { findFinding } from "@/lib/data";
import { verifyFix } from "@/lib/ai";

// The agent checks a developer's fix for a confirmed true positive.
// Billed once per finding through the fix_verified meter.
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const customerId: string = body.customer;
    const found = findFinding(body.findingId ?? body.avId);
    if (!found || !found.finding.fixedCode) {
      return Response.json({ error: "No fix submitted for this finding" }, { status: 404 });
    }
    const { finding } = found;
    const customer = await getCustomer(customerId);
    if (customer.metadata.status !== "active") {
      return Response.json({ error: "Subscription not active" }, { status: 402 });
    }

    const { check, source, error } = await verifyFix(finding);
    const fp = fingerprint(finding.ruleId, finding.file, finding.code);
    const verified = readList(customer.metadata, "v");
    let billing: { billed: boolean; reason: string };

    if (verified.includes(fp)) {
      billing = { billed: false, reason: "Not billed: this fix was already verified." };
    } else {
      await stripe().billing.meterEvents.create({
        event_name: METERS.fixVerified.event_name,
        identifier: `${customerId}_fix_${fp}`,
        payload: { stripe_customer_id: customerId, value: "1" },
      });
      await stripe().customers.update(customerId, {
        metadata: writeList("v", [...verified, fp]),
      });
      billing = { billed: true, reason: `Billed 1 fix verification to meter '${METERS.fixVerified.event_name}'.` };
    }

    return Response.json({ findingId: finding.id, check, source, aiError: error, billing });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
