import { stripe, getCustomer, activeSubscription } from "@/lib/stripe";

// Demo control: move this customer's test clock past the end of the billing
// period. Stripe then closes the month, creates the invoice from the meters and
// charges the saved card. invoice.paid arrives through the webhook.
export async function POST(req: Request) {
  try {
    const { customer: customerId } = await req.json();
    const s = stripe();
    const customer = await getCustomer(customerId);
    const clockId =
      typeof customer.test_clock === "string" ? customer.test_clock : customer.test_clock?.id;
    if (!clockId) return Response.json({ error: "This customer has no test clock" }, { status: 400 });

    const sub = await activeSubscription(customerId);
    const periodEnd = sub?.items.data[0]?.current_period_end;
    if (!periodEnd) return Response.json({ error: "No active billing period" }, { status: 400 });

    const clock = await s.testHelpers.testClocks.retrieve(clockId);
    if (clock.status === "advancing") {
      return Response.json({ ok: true, message: "Already advancing" });
    }
    // Two hours past period end: enough for the invoice to finalize and be paid.
    const target = Math.max(periodEnd + 2 * 3600, clock.frozen_time + 3600);
    await s.testHelpers.testClocks.advance(clockId, { frozen_time: target });
    return Response.json({ ok: true, target });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
