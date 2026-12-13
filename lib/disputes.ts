import { stripe, getCustomer, getCatalog, readList, writeList, activeSubscription, SAAS_TAX_CODE } from "./stripe";
import { marginalReviewCents, REVIEW_TIERS } from "./pricing";

export type Settlement = {
  fingerprint: string;
  findingId: string;
  result: "agent_right" | "agent_wrong";
  money: "refunded" | "charge_stands" | "refund_reversed";
  cents: number;
  message: string;
};

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

// What one review costs this customer right now: the graduated tier their usage
// this period has reached ($1.00, then $0.60 after 1,000, then $0.40 after 5,000).
// Read from Stripe's own invoice preview, so the refund matches what was charged.
export async function currentReviewRate(customerId: string, subscriptionId?: string) {
  try {
    const { avReviewPrice } = await getCatalog();
    const preview = await stripe().invoices.createPreview({ customer: customerId, subscription: subscriptionId });
    let count = 0;
    for (const line of preview.lines.data) {
      const p = line.pricing?.price_details?.price;
      if ((typeof p === "string" ? p : p?.id) === avReviewPrice) count += line.quantity ?? 0;
    }
    return { cents: marginalReviewCents(Math.max(count, 1)), count };
  } catch {
    return { cents: REVIEW_TIERS[0].cents, count: 0 };
  }
}

// Refunded entries are "fingerprint.cents", so a reversal bills back exactly what was refunded.
const refundedCents = (entries: string[], fp: string) => {
  const e = entries.find((x) => x.split(".")[0] === fp);
  return e ? Number(e.split(".")[1]) || REVIEW_TIERS[0].cents : null;
};

// Settles a dispute. Refunds and reversals are invoice items on the customer's
// subscription, so they show up as lines on the next invoice.
//   agent_wrong  -> refund the review at the customer's current tier rate, once.
//   agent_right  -> charge stands; if a refund was given earlier, bill it back.
export async function settleDispute(
  customerId: string,
  fp: string,
  findingId: string,
  result: "agent_right" | "agent_wrong",
  detail: string
): Promise<Settlement> {
  const s = stripe();
  const customer = await getCustomer(customerId);
  const disputes = readList(customer.metadata, "d");
  const refunded = readList(customer.metadata, "r");
  const sub = await activeSubscription(customerId);
  const earlier = refundedCents(refunded, fp);

  let money: Settlement["money"] = "charge_stands";
  let cents = 0;
  let newRefunded = refunded;

  if (result === "agent_wrong" && earlier === null) {
    const rate = await currentReviewRate(customerId, sub?.id);
    cents = rate.cents;
    await s.invoiceItems.create({
      customer: customerId,
      subscription: sub?.id,
      currency: "usd",
      tax_code: SAAS_TAX_CODE,
      amount: -cents,
      description: `Refund ${findingId}: outcome proved the agent's verdict wrong (${usd(cents)} tier rate)`,
      metadata: { fingerprint: fp, finding_id: findingId, kind: "refund", usage_this_period: String(rate.count) },
    });
    money = "refunded";
    newRefunded = [...refunded, `${fp}.${cents}`];
  } else if (result === "agent_right" && earlier !== null) {
    cents = earlier;
    await s.invoiceItems.create({
      customer: customerId,
      subscription: sub?.id,
      currency: "usd",
      tax_code: SAAS_TAX_CODE,
      amount: cents,
      description: `Refund reversed ${findingId}: outcome showed the agent was right`,
      metadata: { fingerprint: fp, finding_id: findingId, kind: "refund_reversal" },
    });
    money = "refund_reversed";
    newRefunded = refunded.filter((x) => x.split(".")[0] !== fp);
  }

  await s.customers.update(customerId, {
    metadata: {
      ...writeList("d", disputes.filter((d) => !d.startsWith(fp + ":"))),
      ...writeList("r", newRefunded),
    },
  });

  const message =
    money === "refunded"
      ? `Agent was wrong. ${detail} ${usd(cents)} refunded on the next invoice (your current tier rate).`
      : money === "refund_reversed"
        ? `Agent was right. ${detail} The earlier refund is billed back (+${usd(cents)}).`
        : `Agent was right. ${detail} The charge stands.`;

  return { fingerprint: fp, findingId, result, money, cents, message };
}
