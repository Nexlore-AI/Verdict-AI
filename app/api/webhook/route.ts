import Stripe from "stripe";
import { stripe, getCustomer, appendLog } from "@/lib/stripe";

// Stripe -> Verdict. Verifies the signature on the raw body, then updates the
// customer's account status. The console reads that status, so a webhook visibly
// unlocks the account (checkout) and marks invoices paid or failed.
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("STRIPE_WEBHOOK_SECRET not set", { status: 500 });

  const body = await req.text();
  const sig = req.headers.get("stripe-signature") || "";
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(body, sig, secret);
  } catch (e) {
    return new Response(`Bad signature: ${(e as Error).message}`, { status: 400 });
  }

  try {
    const obj = event.data.object as unknown as Record<string, unknown>;
    const customerId =
      typeof obj.customer === "string"
        ? obj.customer
        : (obj.customer as { id?: string } | null)?.id;
    if (!customerId) return Response.json({ received: true, skipped: "no customer" });

    const customer = await getCustomer(customerId);
    if (customer.metadata.app !== "verdict") return Response.json({ received: true, skipped: "not ours" });

    // Each event is applied once, even if Stripe delivers it again.
    if ((customer.metadata.seen || "").split(",").includes(event.id.slice(-10))) {
      return Response.json({ received: true, duplicate: true });
    }
    const seen = [event.id.slice(-10), ...(customer.metadata.seen || "").split(",").filter(Boolean)]
      .slice(0, 30)
      .join(",");

    let status = customer.metadata.status;
    let detail = "";
    switch (event.type) {
      case "checkout.session.completed":
        status = "active";
        detail = "Subscription started. Account unlocked.";
        break;
      case "invoice.paid": {
        const inv = event.data.object as Stripe.Invoice;
        status = "active";
        detail = `Invoice ${inv.number ?? ""} paid: $${(inv.amount_paid / 100).toFixed(2)}`;
        break;
      }
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice;
        status = "past_due";
        detail = `Payment failed for invoice ${inv.number ?? ""}. New reviews paused.`;
        break;
      }
      case "customer.subscription.updated": {
        // Catches a subscription that recovers from (or falls into) past_due outside an invoice event.
        const sub = event.data.object as Stripe.Subscription;
        const next = ["active", "trialing"].includes(sub.status)
          ? "active"
          : ["past_due", "unpaid"].includes(sub.status)
            ? "past_due"
            : null;
        if (!next || next === status || status === "pending") {
          return Response.json({ received: true, ignored: `subscription ${sub.status}` });
        }
        status = next;
        detail = next === "active" ? "Subscription active again. Reviews resumed." : "Subscription past due. New reviews paused.";
        break;
      }
      case "customer.subscription.deleted":
        status = "canceled";
        detail = "Subscription cancelled.";
        break;
      default:
        return Response.json({ received: true, ignored: event.type });
    }

    await stripe().customers.update(customerId, {
      metadata: {
        status,
        seen,
        wh_log: appendLog(customer.metadata, { t: event.type, at: event.created, d: detail }),
      },
    });
    return Response.json({ received: true });
  } catch (e) {
    // 500 makes Stripe retry later
    return new Response(`Handler error: ${(e as Error).message}`, { status: 500 });
  }
}
