import { getShippingFee } from "@/lib/data/shipping";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { getCustomerDefaultLocation } from "@/lib/data/customer/locations";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import CheckoutView from "./checkout-view";
import styles from "./page.module.css";

export default async function CheckoutScreen({ direct }: { direct: boolean }) {
  const checkoutPath = direct ? "/checkout/buy-now" : "/checkout";
  const user = await getUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(checkoutPath)}`);
  }

  const customer = await getOrCreateCustomer(user);
  if (!customer) {
    return (
      <>
        <CustomerHeader />
        <main className={styles.page}>
          <div className={styles.container}>
            <h1 className={styles.title}>Checkout</h1>
            <p className={styles.text}>
              We couldn&apos;t load your customer account. Please try again later.
            </p>
          </div>
        </main>
        <CustomerFooter />
      </>
    );
  }

  const location = await getCustomerDefaultLocation(customer.id);

  const shipping = await getShippingFee();
  if (shipping.data === null) return <><CustomerHeader /><main className={styles.page}><div className={styles.container}><h1 className={styles.title}>Checkout</h1><p role="alert">{shipping.error}</p></div></main><CustomerFooter /></>;
  return (
    <>
      <CustomerHeader />
      <main className={styles.page}>
        <div className={styles.container}>
          <h1 className={styles.title}>Checkout</h1>
          <CheckoutView key={direct ? "buy-now" : "cart"}
            direct={direct}
            shippingFee={shipping.data}
            deliveryRecipientName={customer.delivery_recipient_name ?? customer.full_name}
            customerPhone={customer.phone ?? ""}
            location={location ? {
              label: location.label,
              address: location.address,
              landmark: location.landmark,
            } : null}
          />
        </div>
      </main>
      <CustomerFooter />
    </>
  );
}

