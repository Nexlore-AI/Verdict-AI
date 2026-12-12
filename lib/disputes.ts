import { stripe, getCustomer, readList, writeList, activeSubscription } from "./stripe";

const REVIEW_PRICE_CENTS = 100; // first tier of the AV review price

export type Settlement = {
  fingerprint: string;
  avId: string;
  result: "agent_right" | "agent_wrong";
  money: "refunded" | "charge_stands" | "refund_reversed";
  message: string;
};

// Settles a dispute. Refunds and reversals are invoice items on the customer's
// subscription, so they show up as lines on the next invoice.
//   agent_wrong  -> refund the review (-$1.00), once.
//   agent_right  -> charge stands; if a refund was given earlier, bill it back (+$1.00).
export async function settleDispute(
  customerId: string,
  fp: string,
  avId: string,
  result: "agent_right" | "agent_wrong",
  detail: string
): Promise<Settlement> {
  const s = stripe();
  const customer = await getCustomer(customerId);
  const disputes = readList(customer.metadata, "d");
  const refunded = readList(customer.metadata, "r");
  const sub = await activeSubscription(customerId);
  const wasRefunded = refunded.includes(fp);

  let money: Settlement["money"] = "charge_stands";
  let newRefunded = refunded;

  if (result === "agent_wrong" && !wasRefunded) {
    await s.invoiceItems.create({
      customer: customerId,
      subscription: sub?.id,
      currency: "usd",
      amount: -REVIEW_PRICE_CENTS,
      description: `Refund ${avId}: outcome proved the agent's verdict wrong`,
      metadata: { fingerprint: fp, av_id: avId, kind: "refund" },
    });
    money = "refunded";
    newRefunded = [...refunded, fp];
  } else if (result === "agent_right" && wasRefunded) {
    await s.invoiceItems.create({
      customer: customerId,
      subscription: sub?.id,
      currency: "usd",
      amount: REVIEW_PRICE_CENTS,
      description: `Refund reversed ${avId}: outcome showed the agent was right`,
      metadata: { fingerprint: fp, av_id: avId, kind: "refund_reversal" },
    });
    money = "refund_reversed";
    newRefunded = refunded.filter((x) => x !== fp);
  }

  await s.customers.update(customerId, {
    metadata: {
      ...writeList("d", disputes.filter((d) => !d.startsWith(fp + ":"))),
      ...writeList("r", newRefunded),
    },
  });

  const message =
    money === "refunded"
      ? `Agent was wrong. ${detail} $1.00 refunded on the next invoice.`
      : money === "refund_reversed"
        ? `Agent was right. ${detail} The earlier refund is billed back (+$1.00).`
        : `Agent was right. ${detail} The charge stands.`;

  return { fingerprint: fp, avId, result, money, message };
}
