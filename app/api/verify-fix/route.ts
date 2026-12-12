import { stripe, getCustomer, fingerprint, readList, writeList, METERS } from "@/lib/stripe";
import { findAv } from "@/lib/data";
import { verifyFix } from "@/lib/ai";

// The agent checks a developer's fix for a confirmed true positive.
// Billed once per finding through the fix_verified meter.
export async function POST(req: Request) {
  try {
    const { customer: customerId, avId } = await req.json();
    const found = findAv(avId);
    if (!found || !found.av.fixedCode) {
      return Response.json({ error: "No fix submitted for this AV" }, { status: 404 });
    }
    const { av } = found;
    const customer = await getCustomer(customerId);
    if (customer.metadata.status !== "active") {
      return Response.json({ error: "Subscription not active" }, { status: 402 });
    }

    const { check, source, error } = await verifyFix(av);
    const fp = fingerprint(av.ruleId, av.file, av.code);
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

    return Response.json({ avId, check, source, aiError: error, billing });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
