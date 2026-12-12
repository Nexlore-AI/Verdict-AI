import type { NextRequest } from "next/server";
import { stripe, getCatalog } from "@/lib/stripe";

// Sign-up: creates a customer on its own test clock (so the demo can jump to
// month end), then sends them to Stripe Checkout for the subscription.
export async function POST(req: NextRequest) {
  try {
    const { email, company } = await req.json();
    if (!email || !company) {
      return Response.json({ error: "Email and company are required" }, { status: 400 });
    }
    const s = stripe();
    const catalog = await getCatalog();
    const origin = req.nextUrl.origin;

    const clock = await s.testHelpers.testClocks.create({
      frozen_time: Math.floor(Date.now() / 1000),
      name: `Verdict demo: ${String(company).slice(0, 40)}`,
    });
    const customer = await s.customers.create({
      email,
      name: company,
      test_clock: clock.id,
      metadata: { status: "pending", app: "verdict" },
    });

    const session = await s.checkout.sessions.create({
      mode: "subscription",
      customer: customer.id,
      line_items: [
        { price: catalog.platformPrice, quantity: 1 },
        { price: catalog.avReviewPrice },
        { price: catalog.fixVerifyPrice },
      ],
      success_url: `${origin}/console?customer=${customer.id}`,
      cancel_url: `${origin}/?cancelled=1`,
    });

    return Response.json({ url: session.url });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
