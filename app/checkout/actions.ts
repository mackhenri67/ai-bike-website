"use server";

import { parseShippingFee } from "@/lib/admin-settings-validation";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { getCustomerDefaultLocation } from "@/lib/data/customer/locations";
import { createCustomerOrder } from "@/lib/data/customer/orders";
import type { CheckoutLineInput } from "@/lib/data/customer/types";

export type PlaceOrderState = {
  error: string | null;
};

/**
 * Server Action: places the order for the signed-in customer using the
 * cart lines the client serialized into the hidden `items` field.
 *
 * All pricing, stock and variant data is re-validated server-side inside
 * `createCustomerOrder` — the client cart values are only hints.
 */
export async function placeOrder(
  prevState: PlaceOrderState | undefined,
  formData: FormData,
): Promise<PlaceOrderState> {
  const supabase = await createClient();
  if (!supabase) {
    return {
      error: "Supabase is not configured. Please refresh and try again.",
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "You must be signed in to place an order." };
  }

  const customer = await getOrCreateCustomer(user);
  if (!customer) {
    return {
      error: "We couldn't load your customer account. Please try again.",
    };
  }

  const fulfillmentMethod = String(formData.get("fulfillment_method") ?? "delivery");
  if (fulfillmentMethod !== "delivery" && fulfillmentMethod !== "pickup") {
    return { error: "Please choose a fulfillment method." };
  }

  const paymentMethod = String(formData.get("payment_method") ?? "gcash");
  if (paymentMethod !== "gcash" && paymentMethod !== "cod") {
    return { error: "Please choose a payment method." };
  }
  if (fulfillmentMethod === "pickup" && paymentMethod !== "gcash") {
    return { error: "Store pickup currently requires GCash payment." };
  }

  const deliveryRecipientName = String(customer.delivery_recipient_name ?? "").trim();
  if (fulfillmentMethod === "delivery" && (deliveryRecipientName.length < 2 || deliveryRecipientName.length > 150 || !/\p{L}/u.test(deliveryRecipientName))) {
    return { error: "Please add a valid recipient name in Delivery Details before placing your order." };
  }

  if (fulfillmentMethod === "delivery") {
    const location = await getCustomerDefaultLocation(customer.id);
    if (!location) {
      return { error: "Add a delivery address before placing a delivery order." };
    }
    if (!customer.phone?.trim()) {
      return { error: "Add a contact number to your delivery details before placing a delivery order." };
    }
  }

  let items: CheckoutLineInput[];
  try {
    const raw = JSON.parse(String(formData.get("items") ?? "")) as unknown;
    if (!Array.isArray(raw) || raw.length > 100)
      throw new Error("items must be an array");
    items = raw.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry))
        throw new Error("Invalid cart line");
      const line = entry as Record<string, unknown>;
      return {
        productId: String(line.productId ?? ""),
        variantId:
          typeof line.variantId === "string" ? line.variantId : undefined,
        options:
          line.options &&
          typeof line.options === "object" &&
          !Array.isArray(line.options)
            ? (line.options as Record<string, string>)
            : undefined,
        builderStepNumber:
          typeof line.builderStepNumber === "number"
            ? line.builderStepNumber
            : undefined,
        slug: line.slug ? String(line.slug) : undefined,
        name: String(line.name ?? "Product"),
        price: Number(line.price ?? 0),
        size: String(line.size ?? ""),
        color: String(line.color ?? ""),
        quantity: Number(line.quantity ?? 0),
      };
    });
  } catch {
    return {
      error:
        "Your cart could not be read. Please go back to your cart and try again.",
    };
  }

  if (items.length === 0) {
    return { error: "Your cart is empty. Add a product before checking out." };
  }

  const expectedShippingFee = parseShippingFee(formData.get("shipping_fee"));
  if (expectedShippingFee === null) return { error: "Refresh checkout to load the current shipping fee." };
  if (fulfillmentMethod === "pickup" && expectedShippingFee !== 0) {
    return { error: "Refresh checkout to review the pickup total." };
  }
  const result = await createCustomerOrder({
    expectedShippingFee,
    items,
    recipientName: fulfillmentMethod === "delivery" ? deliveryRecipientName : customer.full_name,
    paymentMethod,
    fulfillmentMethod,
  });

  if (result.error || !result.data) {
    return {
      error:
        result.error ??
        "Something went wrong while placing your order. Please try again.",
    };
  }

  const source = formData.get("checkout_mode") === "buy-now" ? "buy-now" : "cart";
  if (result.data.paymentMethod === "gcash") {
    // GCash orders continue to the dedicated payment page where the customer
    // scans the merchant QR code and submits their payment proof. `placed=1`
    // tells that page the order was just created so it can clear the cart.
    redirect(
      `/gcash-payment/${encodeURIComponent(result.data.orderNumber)}?placed=1&source=${source}`,
    );
  }

  redirect(
    `/checkout/success?order=${encodeURIComponent(result.data.orderNumber)}&placed=1&source=${source}`,
  );
}
