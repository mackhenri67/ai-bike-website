"use client";

import { useDirectCheckout } from "@/components/customer/direct-checkout";
import { useMemo, useState } from "react";
import { useActionState } from "react";
import Link from "next/link";
import { useCart } from "@/components/customer/CartContext";
import {
  calculateSubtotal,
  calculateTotal,
  formatCurrency,
} from "@/components/customer/cart-store";
import { STORE_INFO } from "@/components/customer/data";
import { placeOrder } from "./actions";
import styles from "./page.module.css";

type CheckoutViewProps = {
  direct?: boolean;
  shippingFee: number;
  customerName: string;
  location: {
    label: string | null;
    address: string;
  } | null;
};

const PAYMENT_METHODS = [
  {
    value: "gcash" as const,
    title: "GCash",
    description: "Pay securely with your GCash wallet.",
  },
  {
    value: "cod" as const,
    title: "Cash on Delivery",
    description: "Pay in cash when your order arrives.",
  },
];

export default function CheckoutView({
  customerName,
  location,
  direct = false,
  shippingFee,
}: CheckoutViewProps) {
  const { items } = useCart();
  const directItems = useDirectCheckout();
  const [fulfillmentMethod, setFulfillmentMethod] = useState<"delivery" | "pickup" | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"gcash" | "cod">("gcash");
  const [state, formAction, isPlacing] = useActionState(placeOrder, {
    error: null,
  });

  const selectedItems = useMemo(
    () => direct ? (directItems ?? []) : items.filter((item) => item.selected),
    [items, direct, directItems],
  );

  const subtotal = useMemo(
    () => calculateSubtotal(selectedItems),
    [selectedItems],
  );
  const shippingCharge = fulfillmentMethod === "delivery" ? shippingFee : 0;
  const total = useMemo(
    () => calculateTotal(subtotal, shippingCharge),
    [subtotal, shippingCharge],
  );
  const needsDeliveryLocation = fulfillmentMethod === "delivery" && !location;
  const canPlaceOrder = fulfillmentMethod !== null && !needsDeliveryLocation;

  if (selectedItems.length === 0) {
    return (
      <div className={styles.emptyCard}>
        <h2 className={styles.cardTitle}>{direct ? "No Buy Now selection" : "Your cart is empty"}</h2>
        <p className={styles.text}>
          {direct ? "Return to the product or bike builder and click Buy Now again." : "Select at least one product in your cart before checking out."}
        </p>
        <Link href={direct ? "/products" : "/cart"} className={styles.button}>
          {direct ? "Browse products" : "Go to Cart"}
        </Link>
      </div>
    );
  }

  const itemsJson = JSON.stringify(
    selectedItems.map((item) => ({
      productId: item.productId,
      name: item.name,
      price: item.price,
      variantId: item.variantId,
      options: item.options,
      builderStepNumber: item.builderStepNumber,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
    })),
  );

  return (
    <form className={styles.checkoutForm} action={formAction} noValidate>
      <input type="hidden" name="shipping_fee" value={shippingCharge} />
      <input type="hidden" name="checkout_mode" value={direct ? "buy-now" : "cart"} />
      <input type="hidden" name="items" value={itemsJson} />
      <input type="hidden" name="payment_method" value={paymentMethod} />
      <input type="hidden" name="fulfillment_method" value={fulfillmentMethod ?? ""} />

      <div className={styles.grid}>
        <section className={styles.card} aria-label="Payment method and fulfillment details">
          <section className={styles.choiceBlock} aria-labelledby="payment-title">
            <h2 className={styles.cardTitle} id="payment-title">Choose Payment Method</h2>

            <div className={styles.paymentOptions}>
              <div className={styles.paymentOption}>
                <label className={styles.paymentChoice}>
                  <input
                    type="radio"
                    name="payment_choice"
                    value="gcash"
                    checked={paymentMethod === "gcash"}
                    onChange={() => setPaymentMethod("gcash")}
                    className={styles.radio}
                  />
                  <span className={styles.paymentCopy}>
                    <span className={styles.paymentTitle}>GCash</span>
                    <span className={styles.paymentDesc}>Pay securely with your GCash wallet.</span>
                  </span>
                </label>

                {paymentMethod === "gcash" ? (
                  <div className={styles.fulfillmentPicker}>
                    {fulfillmentMethod === null ? (
                      <>
                        <p className={styles.fulfillmentPrompt}>How would you like to receive your order?</p>
                        <div className={styles.fulfillmentMiniOptions}>
                          <button
                            type="button"
                            className={styles.fulfillmentMiniButton}
                            onClick={() => setFulfillmentMethod("delivery")}
                          >
                            <span className={styles.fulfillmentMiniTitle}>Delivery</span>
                            <span className={styles.fulfillmentMiniDesc}>To your address</span>
                          </button>
                          <button
                            type="button"
                            className={styles.fulfillmentMiniButton}
                            onClick={() => setFulfillmentMethod("pickup")}
                          >
                            <span className={styles.fulfillmentMiniTitle}>Store Pickup</span>
                            <span className={styles.fulfillmentMiniDesc}>Collect at the store</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className={styles.selectedFulfillment}>
                        <span>
                          <span className={styles.selectedFulfillmentLabel}>FULFILLMENT</span>
                          <span className={styles.selectedFulfillmentTitle}>
                            {fulfillmentMethod === "delivery" ? "Delivery" : "Store Pickup"}
                          </span>
                        </span>
                        <button
                          type="button"
                          className={styles.changeFulfillmentButton}
                          onClick={() => setFulfillmentMethod(null)}
                        >
                          Change
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              <div className={styles.paymentOption}>
                <label className={styles.paymentChoice}>
                  <input
                    type="radio"
                    name="payment_choice"
                    value="cod"
                    checked={paymentMethod === "cod"}
                    onChange={() => {
                      setPaymentMethod("cod");
                      setFulfillmentMethod("delivery");
                    }}
                    className={styles.radio}
                  />
                  <span className={styles.paymentCopy}>
                    <span className={styles.paymentTitle}>Cash on Delivery</span>
                    <span className={styles.paymentDesc}>Pay in cash when your order arrives. Delivery only.</span>
                  </span>
                </label>
              </div>
            </div>

            {fulfillmentMethod === "delivery" ? (
              <div className={styles.fulfillmentDetails}>
                <h3 className={styles.detailsTitle}>Delivery Details</h3>
                <p className={styles.deliveryName}>{customerName}</p>
                {location?.label ? <p className={styles.deliveryLabel}>{location.label}</p> : null}
                {location ? (
                  <p className={styles.deliveryAddress}>{location.address}</p>
                ) : (
                  <p className={styles.error}>Add a delivery address before placing your order.</p>
                )}
                <Link href={"/location?next=" + encodeURIComponent(direct ? "/checkout/buy-now" : "/checkout")} className={styles.editLink}>
                  {location ? "Change delivery location" : "Add delivery location"}
                </Link>
              </div>
            ) : null}

            {fulfillmentMethod === "pickup" ? (
              <div className={styles.fulfillmentDetails}>
                <h3 className={styles.detailsTitle}>Store Pickup Details</h3>
                <p className={styles.deliveryName}>{STORE_INFO.name}</p>
                <p className={styles.deliveryAddress}>
                  {[STORE_INFO.addressLine1, STORE_INFO.addressLine2].filter(Boolean).join(" ")}
                </p>
                <p className={styles.text}>
                  We&apos;ll notify you when your order is ready. Please wait for the pickup notification before visiting the store.
                </p>
                <a className={styles.editLink} href={STORE_INFO.directionsUrl} target="_blank" rel="noreferrer">
                  View store directions
                </a>
              </div>
            ) : null}

            {paymentMethod === "gcash" ? (
              <p className={styles.note}>
                After confirming your order, you&apos;ll be taken to a payment page where you can scan the GCash QR code and upload your payment proof. LNR Cycle Center verifies the payment before fulfillment.
              </p>
            ) : (
              <p className={styles.note}>
                Pay the rider in cash when your order arrives. Cash on Delivery is only available for delivery orders.
              </p>
            )}
          </section>
        </section>

        <section className={styles.card + " " + styles.summaryCard} aria-labelledby="summary-title">
          <h2 className={styles.cardTitle} id="summary-title">Order Summary</h2>
          <ul className={styles.lineList}>
            {selectedItems.map((item) => (
              <li key={item.key} className={styles.line}>
                <img className={styles.lineImage} src={item.image} alt={item.name} />
                <div className={styles.lineCopy}>
                  <span className={styles.lineName}>{item.name}</span>
                  <span className={styles.lineMeta}>
                    {[item.color, item.size].filter(Boolean).join(" · ") || "Standard"}
                  </span>
                  <span className={styles.lineMeta}>× {item.quantity}</span>
                  <span className={styles.linePrice}>{formatCurrency(item.price * item.quantity)}</span>
                </div>
              </li>
            ))}
          </ul>
          <dl className={styles.totals}>
            <div className={styles.totalRow}>
              <dt>Subtotal</dt>
              <dd>{formatCurrency(subtotal)}</dd>
            </div>
            <div className={styles.totalRow}>
              <dt>{fulfillmentMethod === null ? "Fulfillment" : fulfillmentMethod === "delivery" ? "Shipping" : "Store Pickup"}</dt>
              <dd>{fulfillmentMethod === null ? "Choose below" : fulfillmentMethod === "delivery" ? formatCurrency(shippingCharge) : "No shipping fee"}</dd>
            </div>
            <div className={styles.totalRow + " " + styles.grand}>
              <dt>{fulfillmentMethod === null ? "Subtotal so far" : "Total"}</dt>
              <dd>{formatCurrency(total)}</dd>
            </div>
          </dl>
        </section>
      </div>

      {state.error ? <p role="alert" className={styles.formError}>{state.error}</p> : null}
      <button type="submit" className={styles.submitButton} disabled={isPlacing || !canPlaceOrder}>
        {isPlacing ? "Placing order…" : fulfillmentMethod === null ? "Choose delivery or pickup" : needsDeliveryLocation ? "Add delivery location" : "Confirm Order"}
      </button>
    </form>
  );
}
