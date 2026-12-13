import type Stripe from "stripe";
import { stripe, getCatalog, METERS, LOOKUP, SAAS_TAX_CODE } from "@/lib/stripe";
import { PLATFORM_CENTS, REVIEW_CENTS, FIX_CENTS } from "@/lib/pricing";

// One-time, idempotent setup of everything Verdict needs in Stripe.
// Protected by SETUP_TOKEN so only the owner can run it.
// Software as a service (SaaS), business use.

export async function POST(req: Request) {
  const { token, webhookUrl } = await req.json().catch(() => ({}));
  if (!process.env.SETUP_TOKEN || token !== process.env.SETUP_TOKEN) {
    return Response.json({ error: "Wrong or missing setup token" }, { status: 401 });
  }
  const s = stripe();
  const log: string[] = [];

  try {
    // 1. Meters
    const existing = await s.billing.meters.list({ status: "active", limit: 100 });
    const meterIds: Record<string, string> = {};
    for (const m of Object.values(METERS)) {
      const found = existing.data.find((x) => x.event_name === m.event_name);
      if (found) {
        meterIds[m.event_name] = found.id;
        if (found.display_name !== m.display_name) {
          await s.billing.meters.update(found.id, { display_name: m.display_name });
          log.push(`Renamed meter '${m.event_name}' to '${m.display_name}'`);
        } else {
          log.push(`Meter '${m.event_name}' already exists`);
        }
      } else {
        const created = await s.billing.meters.create({
          display_name: m.display_name,
          event_name: m.event_name,
          default_aggregation: { formula: "sum" },
          customer_mapping: { type: "by_id", event_payload_key: "stripe_customer_id" },
          value_settings: { event_payload_key: "value" },
        });
        meterIds[m.event_name] = created.id;
        log.push(`Created meter '${m.event_name}'`);
      }
    }

    // 2. One product per billed item, so invoice lines read clearly. Prices are
    //    found again later by lookup_key. Every product carries a tax code, which
    //    Managed Payments (on by default in new sandboxes) requires.
    const items: {
      lookup: string;
      product: string;
      description: string;
      price: Omit<Stripe.PriceCreateParams, "product" | "lookup_key" | "transfer_lookup_key">;
      log: string;
      formerNames?: string[];
    }[] = [
      {
        lookup: LOOKUP.platform,
        product: "Verdict platform",
        description: "Workspace, scanner and Jira integrations, audit trail.",
        price: { nickname: "Enterprise platform fee", currency: "usd", unit_amount: PLATFORM_CENTS, recurring: { interval: "month" } },
        log: `enterprise platform fee $${(PLATFORM_CENTS / 100).toLocaleString("en-US")}/month`,
      },
      {
        lookup: LOOKUP.avReview,
        product: "Findings reviewed",
        formerNames: ["AV IDs reviewed"],
        description:
          "Each scanner finding the agent reviews (a ServiceNow AVIT, DefectDojo finding, Jira issue...). A finding re-reported in a later scan is never billed again.",
        price: {
          nickname: "Finding reviewed",
          currency: "usd",
          unit_amount: REVIEW_CENTS,
          recurring: { interval: "month", usage_type: "metered", meter: meterIds[METERS.avReviewed.event_name] },
        },
        log: `finding review $${(REVIEW_CENTS / 100).toFixed(2)} each`,
      },
      {
        lookup: LOOKUP.fixVerify,
        product: "Fixes verified",
        description: "Each remediation the agent checks before AppSec closes the finding.",
        price: {
          nickname: "Fix verified",
          currency: "usd",
          unit_amount: FIX_CENTS,
          recurring: { interval: "month", usage_type: "metered", meter: meterIds[METERS.fixVerified.event_name] },
        },
        log: "fix verification $0.50 each",
      },
    ];
    // A workspace already on the earlier plan moves to the new prices on its existing
    // products and meter (getCatalog does that), so no duplicate products are made.
    await getCatalog().catch(() => null);
    const current = await s.prices.list({
      lookup_keys: items.map((i) => i.lookup),
      active: true,
      limit: 10,
      expand: ["data.product"],
    });
    for (const item of items) {
      const price = current.data.find((p) => p.lookup_key === item.lookup);
      const product = price?.product as Stripe.Product | undefined;
      if (price && product && item.formerNames?.includes(product.name)) {
        // Same price, new customer-facing name: rename in place so usage history is kept.
        await s.products.update(product.id, {
          name: item.product,
          description: item.description,
          ...(product.tax_code ? {} : { tax_code: SAAS_TAX_CODE }),
        });
        await s.prices.update(price.id, { nickname: item.price.nickname });
        log.push(`Renamed '${product.name}' to '${item.product}' (price and usage kept)`);
        continue;
      }
      if (price && product?.name === item.product) {
        if (!product.tax_code) {
          await s.products.update(product.id, { tax_code: SAAS_TAX_CODE });
          log.push(`Set tax code on '${item.product}'`);
        }
        log.push(`Price for '${item.product}' already exists`);
        continue;
      }
      const newProduct = await s.products.create({
        name: item.product,
        description: item.description,
        tax_code: SAAS_TAX_CODE,
      });
      await s.prices.create({
        ...item.price,
        product: newProduct.id,
        lookup_key: item.lookup,
        transfer_lookup_key: true,
      } as Stripe.PriceCreateParams);
      log.push(`Created '${item.product}' with price: ${item.log}`);
      if (price) {
        // An older layout kept every price on one product: retire that price.
        await s.prices.update(price.id, { active: false });
        if (product && product.active) await s.products.update(product.id, { active: false }).catch(() => {});
        log.push(`Archived the old shared price for '${item.product}'`);
      }
    }

    // 3. Webhook endpoint (secret is only shown once, at creation)
    let webhookSecret: string | null = null;
    if (webhookUrl) {
      const hooks = await s.webhookEndpoints.list({ limit: 100 });
      const found = hooks.data.find((h) => h.url === webhookUrl);
      const events: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
        "checkout.session.completed",
        "invoice.paid",
        "invoice.payment_failed",
        "customer.subscription.updated",
        "customer.subscription.deleted",
      ];
      if (found) {
        if (events.some((e) => !found.enabled_events.includes(e))) {
          await s.webhookEndpoints.update(found.id, { enabled_events: events });
          log.push(`Updated the events sent to ${webhookUrl} (the signing secret is unchanged)`);
        }
        log.push(`Webhook endpoint already exists for ${webhookUrl} (its secret is in the Stripe Dashboard)`);
      } else {
        const hook = await s.webhookEndpoints.create({
          url: webhookUrl,
          enabled_events: events,
          description: "Verdict demo",
        });
        webhookSecret = hook.secret ?? null;
        log.push(`Created webhook endpoint ${webhookUrl}`);
      }
    }

    return Response.json({ ok: true, log, webhookSecret });
  } catch (e) {
    return Response.json({ error: (e as Error).message, log }, { status: 500 });
  }
}
