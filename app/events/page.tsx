import type { Metadata } from "next";
import Link from "next/link";
import { listPublishedEvents } from "@/lib/data/customer/events";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import ListingPageHeader from "@/components/customer/ListingPageHeader";
import listingStyles from "@/components/customer/ListingPageHeader.module.css";
import EventsExplorer, { type EventListingItem } from "@/components/customer/EventsExplorer";
import { isEventRegistrationOpen } from "@/lib/event-registration-window";
import styles from "./events.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Events | LnR Cycle Center",
  description: "Upcoming cycling events, fun rides and races from LnR Cycle Center.",
};

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const showAll = view === "all";
  const result = await listPublishedEvents(!showAll);
  const events = result.data ?? [];

  const listingEvents: EventListingItem[] = events.map((event) => {
    const categories = event.registration_categories?.length
      ? event.registration_categories
      : [{ name: "General Admission", price: Number(event.price) || 0 }];
    const earlyBirdActive = Boolean(event.early_bird_enabled)
      && (event.early_bird_registration_limit == null
        || Number(event.early_bird_registrations_used ?? event.slots_booked ?? 0) < event.early_bird_registration_limit)
      && (!event.early_bird_deadline || Date.now() < new Date(event.early_bird_deadline).getTime());
    const regularStartingPrice = Math.min(...categories.map((item) => Number(item.price) || 0));
    const startingPrice = Math.min(...categories.map((item) => {
      const regular = Number(item.price) || 0;
      const early = item.early_bird_price == null ? null : Number(item.early_bird_price);
      return earlyBirdActive && early !== null && Number.isFinite(early) && early < regular ? early : regular;
    }));

    return {
      id: event.id,
      slug: event.slug,
      title: event.title,
      category: event.category || "Cycling",
      location: event.location,
      eventDate: event.event_date,
      bannerImageUrl: event.banner_image_url,
      startingPrice,
      regularStartingPrice,
      hasEarlyBird: earlyBirdActive && startingPrice < regularStartingPrice,
      capacity: Number(event.capacity) || 0,
      slotsBooked: Number(event.slots_booked) || 0,
      registrationOpen: isEventRegistrationOpen(event),
    };
  });

  return (
    <div className={styles.page}>
      <CustomerHeader />
      <main className={styles.main}>
        <section className={styles.section}>
          <ListingPageHeader title="Events" light>
            Join our fun rides, races and community events. Reserve your slot
            and pay securely with GCash.
          </ListingPageHeader>
          <div className={`${listingStyles.container} ${listingStyles.content}`}>
            <nav className={styles.tabs} aria-label="Event collections">
              <Link href="/events" className={!showAll ? styles.activeTab : styles.tab} aria-current={!showAll ? "page" : undefined}>
                Upcoming Events
              </Link>
              <Link href="/events?view=all" className={showAll ? styles.activeTab : styles.tab} aria-current={showAll ? "page" : undefined}>
                All Events
              </Link>
            </nav>
            {result.error ? <p className={styles.error} role="alert">{result.error}</p> : null}
            <EventsExplorer events={listingEvents} showAll={showAll} />
          </div>
        </section>
      </main>
      <CustomerFooter />
    </div>
  );
}
