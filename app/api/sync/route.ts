import { stripe, getCustomer, activeSubscription, appendLog } from "@/lib/stripe";

// Backup for a live demo: if the webhook has not arrived, check Stripe directly.
// Logged as a manual sync so it is never mistaken for a webhook.
export async function POST(req: Request) {
  try {
    const { customer: customerId } = await req.json();
    const customer = await getCustomer(customerId);
    const sub = await activeSubscription(customerId);
    if (!sub || !["active", "trialing"].includes(sub.status)) {
      return Response.json({ ok: false, message: "No active subscription found in Stripe yet." });
    }
    await stripe().customers.update(customerId, {
      metadata: {
        status: "active",
        wh_log: appendLog(customer.metadata, {
          t: "manual_sync",
          at: Math.floor(Date.now() / 1000),
          d: `Checked Stripe directly: subscription ${sub.status}.`,
        }),
      },
    });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
