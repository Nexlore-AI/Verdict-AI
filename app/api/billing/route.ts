import type { NextRequest } from "next/server";
import { stripe, getCustomer, activeSubscription, readLog, readList, readDecisions, getCatalog } from "@/lib/stripe";

// Everything the console's billing panel shows, read live from Stripe.
export async function GET(req: NextRequest) {
  try {
    const customerId = req.nextUrl.searchParams.get("customer");
    if (!customerId) return Response.json({ error: "customer is required" }, { status: 400 });
    const s = stripe();
    const customer = await getCustomer(customerId);
    const sub = await activeSubscription(customerId);

    let clock: { id: string; frozen_time: number; status: string } | null = null;
    const clockId =
      typeof customer.test_clock === "string" ? customer.test_clock : customer.test_clock?.id;
    if (clockId) {
      const c = await s.testHelpers.testClocks.retrieve(clockId);
      clock = { id: c.id, frozen_time: c.frozen_time, status: c.status };
    }

    let upcoming: {
      total: number;
      period_end: number | null;
      lines: { description: string; amount: number; quantity: number | null; price: string | null }[];
    } | null = null;
    let upcomingError: string | null = null;
    if (sub && ["active", "trialing", "past_due"].includes(sub.status) && clock?.status !== "advancing") {
      try {
        const preview = await s.invoices.createPreview({ customer: customerId, subscription: sub.id });
        upcoming = {
          total: preview.total,
          period_end: preview.period_end ?? null,
          lines: preview.lines.data.map((l) => {
            const p = l.pricing?.price_details?.price;
            return {
              description: l.description ?? "",
              amount: l.amount,
              quantity: l.quantity,
              price: typeof p === "string" ? p : p?.id ?? null,
            };
          }),
        };
      } catch (e) {
        upcomingError = (e as Error).message;
      }
    }

    const invoices =
      clock?.status === "advancing"
        ? []
        : (await s.invoices.list({ customer: customerId, limit: 6 })).data.map((i) => ({
            id: i.id,
            number: i.number,
            status: i.status,
            total: i.total,
            created: i.created,
            url: i.hosted_invoice_url,
            lines: (i.lines?.data ?? []).map((l) => {
              const p = l.pricing?.price_details?.price;
              return {
                description: l.description ?? "",
                amount: l.amount,
                quantity: l.quantity,
                price: typeof p === "string" ? p : p?.id ?? null,
              };
            }),
          }));

    const catalog = await getCatalog().catch(() => null);
    const item = sub?.items.data[0];
    return Response.json({
      customer: { id: customer.id, name: customer.name, email: customer.email },
      status: customer.metadata.status || "pending",
      webhookLog: readLog(customer.metadata),
      disputes: readList(customer.metadata, "d").map((d) => {
        const [fingerprint, code, findingId] = d.split(":");
        return { fingerprint, findingId, agentSaid: code === "F" ? "false_positive" : "true_positive" };
      }),
      refunded: readList(customer.metadata, "r").map((e) => {
        const [fingerprint, cents] = e.split(".");
        return { fingerprint, cents: Number(cents) || 100 };
      }),
      // What the server recorded: which findings were billed (and what the agent said),
      // and every AppSec decision. The console rebuilds its state from this.
      reviewed: readList(customer.metadata, "b").map((e) => {
        const [fingerprint, findingId, code] = e.split(":");
        return { fingerprint, findingId, verdict: code === "F" ? "false_positive" : code === "T" ? "true_positive" : "needs_human" };
      }),
      fixesVerified: readList(customer.metadata, "v"),
      decisions: readDecisions(customer.metadata),
      subscription: sub
        ? {
            id: sub.id,
            status: sub.status,
            current_period_start: item?.current_period_start ?? null,
            current_period_end: item?.current_period_end ?? null,
          }
        : null,
      clock,
      catalog,
      upcoming,
      upcomingError,
      invoices,
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
