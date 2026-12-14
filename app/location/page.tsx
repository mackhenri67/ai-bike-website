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
              <div className={styles.heroKicker}>
                <span className={styles.kickerMark} aria-hidden="true" />
                <span>LNR CYCLE CENTER</span>
                <span className={styles.kickerDivider}>/</span>
                <span>DELIVERY PROFILE</span>
              </div>
              <p className={styles.eyebrow}>YOUR ORDERS, DELIVERED TO THE RIGHT PLACE</p>
              <h1 className={styles.heading}>Delivery details</h1>
              <p className={styles.subheading}>
                {hasSavedLocation
                  ? "Review your delivery point and contact details, or make an update before your next order."
                  : "Set your drop-off point and the best number to reach you. Your details will be ready at checkout."}
              </p>
            </div>
            <div className={styles.heroMeta}>
              <p className={styles.heroMetaLabel}>PROFILE STATUS</p>
              <span className={hasSavedLocation ? styles.savedBadge : styles.requiredBadge}>
                <span className={styles.statusDot} aria-hidden="true" />
                {hasSavedLocation ? "Location saved" : "Setup required"}
              </span>
              <p className={styles.heroHint}>
                Saved securely to your customer profile.
              </p>
              <div className={styles.heroMetaRule} aria-hidden="true">
                <span>01</span>
                <span className={styles.heroMetaRuleLine} />
                <span>02</span>
                <span className={styles.heroMetaRuleCaption}>PIN LOCATION · ADD CONTACT</span>
              </div>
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
