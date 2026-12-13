import { stripe, getCatalog } from "@/lib/stripe";

// The live price list, read from Stripe: what a new workspace subscribes to at Checkout.
export async function GET() {
  try {
    const catalog = await getCatalog();
    const s = stripe();
    const [platform, review, fix] = await Promise.all(
      [catalog.platformPrice, catalog.avReviewPrice, catalog.fixVerifyPrice].map((id) => s.prices.retrieve(id))
    );
    const view = (p: typeof platform) => ({
      id: p.id,
      lookup_key: p.lookup_key,
      nickname: p.nickname,
      currency: p.currency,
      unit_amount: p.unit_amount,
      interval: p.recurring?.interval ?? null,
      usage_type: p.recurring?.usage_type ?? null,
      meter: p.recurring?.meter ?? null,
      livemode: p.livemode,
    });
    return Response.json({ platform: view(platform), findingReviewed: view(review), fixVerified: view(fix) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
