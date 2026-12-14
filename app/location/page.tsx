import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { sanitizeNext } from "@/lib/navigation";
import { getCustomerProfile } from "@/lib/data/customer/profile";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import LocationForm from "./location-form";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Delivery details | LNR Cycle Center",
  description:
    "Add your delivery contact information and choose the exact location for your LNR Cycle Center orders.",
};

type LocationPageProps = {
  searchParams: Promise<{ next?: string }>;
};

export default async function LocationPage({ searchParams }: LocationPageProps) {
  const user = await getUser();
  const { next } = await searchParams;
  const nextPath = sanitizeNext(typeof next === "string" ? next : "", "/profile");

  if (!user) {
    const loginNext = encodeURIComponent(
      `/location?next=${encodeURIComponent(nextPath)}`
    );
    redirect(`/login?next=${loginNext}`);
  }

  const profile = await getCustomerProfile(user.id);
  const hasSavedLocation = Boolean(profile?.location);
  const returnToCheckout = nextPath.startsWith("/checkout");

  return (
    <>
      <CustomerHeader />
      <main className={styles.page}>
        <div className={styles.container}>
          <Link href={nextPath} className={styles.backLink}>
            <span aria-hidden="true">←</span>
            {returnToCheckout ? "Back to checkout" : "Back to profile"}
          </Link>

          <header className={styles.hero}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}>DELIVERY SETUP</p>
              <h1 className={styles.heading}>Delivery details</h1>
              <p className={styles.subheading}>
                {hasSavedLocation
                  ? "Review or update where your orders should be delivered."
                  : "Add your contact information and choose the exact drop-off point for your orders."}
              </p>
            </div>
            <div className={styles.heroMeta}>
              <span className={hasSavedLocation ? styles.savedBadge : styles.requiredBadge}>
                <span className={styles.statusDot} aria-hidden="true" />
                {hasSavedLocation ? "Saved location" : "Required for delivery"}
              </span>
              <p className={styles.heroHint}>
                Your details are saved to your customer profile.
              </p>
            </div>
          </header>

          <LocationForm
            initial={
              profile?.location
                ? {
                    latitude: profile.location.latitude,
                    longitude: profile.location.longitude,
                    address: profile.location.address,
                    label: profile.location.label,
                    landmark: profile.location.landmark,
                  }
                : null
            }
            customerName={profile?.customer.full_name ?? ""}
            customerPhone={profile?.customer.phone ?? ""}
            next={nextPath}
          />
        </div>
      </main>
      <CustomerFooter />
    </>
  );
}
