import type { Metadata } from "next";
import Link from "next/link";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import ListingPageHeader from "@/components/customer/ListingPageHeader";
import listingStyles from "@/components/customer/ListingPageHeader.module.css";
import ProductCard from "@/components/customer/ProductCard";
import productListingStyles from "@/components/customer/BikeEquipment/BikeEquipment.module.css";
import eventListingStyles from "@/app/events/events.module.css";
import { searchCatalogProducts, type CatalogProduct } from "@/lib/products";
import { searchPublishedEvents } from "@/lib/data/customer/events";
import { isEventRegistrationOpen } from "@/lib/event-registration-window";
import type { EventRow } from "@/lib/data/types";
import styles from "./search.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search | LNR Cycle Center",
  description: "Search LNR Cycle Center products and cycling events by name.",
};

type Props = {
  searchParams: Promise<{ q?: string | string[] }>;
};

function formatEventDate(value: string) {
  return new Date(value).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(value);
}

function EventSearchCard({ event }: { event: EventRow }) {
  const bookedOut = event.capacity > 0 && event.slots_booked >= event.capacity;
  const registrationOpen = isEventRegistrationOpen(event);
  const categories = event.registration_categories?.length
    ? event.registration_categories
    : [{ name: "General Admission", price: Number(event.price) || 0 }];
  const earlyBirdActive = Boolean(event.early_bird_enabled)
    && (event.early_bird_registration_limit == null
      || Number(event.early_bird_registrations_used ?? event.slots_booked ?? 0) < event.early_bird_registration_limit)
    && (!event.early_bird_deadline || Date.now() < new Date(event.early_bird_deadline).getTime());
  const regularStartingPrice = Math.min(...categories.map((item) => Number(item.price) || 0));
  const currentStartingPrice = Math.min(...categories.map((item) => {
    const regular = Number(item.price) || 0;
    const early = item.early_bird_price == null ? null : Number(item.early_bird_price);
    return earlyBirdActive && early !== null && Number.isFinite(early) && early < regular
      ? early
      : regular;
  }));
  const hasEarlyBird = earlyBirdActive && currentStartingPrice < regularStartingPrice;

  return (
    <li>
      <Link
        href={`/events/${event.slug}`}
        className={eventListingStyles.card}
        aria-label={event.title}
      >
        <div className={eventListingStyles.imageWrap}>
          {event.banner_image_url ? (
            <img
              src={event.banner_image_url}
              alt={event.title}
              className={eventListingStyles.image}
            />
          ) : (
            <div className={eventListingStyles.imageFallback}>LnR</div>
          )}
          <span className={eventListingStyles.category}>{event.category}</span>
        </div>
        <div className={eventListingStyles.body}>
          <h2 className={eventListingStyles.cardTitle}>{event.title}</h2>
          <p className={eventListingStyles.meta}>
            {formatEventDate(event.event_date)} · {event.location}
          </p>
          <div className={eventListingStyles.footerRow}>
            <span className={eventListingStyles.price}>
              {hasEarlyBird ? (
                <>
                  <span className={eventListingStyles.originalPrice}>{formatCurrency(regularStartingPrice)}</span>
                  <strong>{currentStartingPrice > 0 ? formatCurrency(currentStartingPrice) : "Free"}</strong>
                </>
              ) : currentStartingPrice > 0 ? formatCurrency(currentStartingPrice) : "Free"}
            </span>
            <span className={[
              eventListingStyles.status,
              !registrationOpen || bookedOut ? eventListingStyles.full : eventListingStyles.open,
            ].join(" ")}>
              {!registrationOpen ? "Event ended" : bookedOut ? "Fully booked" : "Open"}
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);

  let productResults: CatalogProduct[] = [];
  let events: EventRow[] = [];
  let eventSearchError: string | null = null;

  if (query) {
    const [products, eventResult] = await Promise.all([
      searchCatalogProducts(query),
      searchPublishedEvents(query),
    ]);
    productResults = products ?? [];
    events = eventResult.data ?? [];
    eventSearchError = eventResult.error;
  }

  const totalResults = productResults.length + events.length;

  return (
    <div className={styles.page}>
      <CustomerHeader />
      <main>
        <ListingPageHeader title="Search results">
          {query
            ? <>Matches for <strong>“{query}”</strong> in product names and published event titles.</>
            : "Search the product catalogue and published events by name using the search field above."}
        </ListingPageHeader>

        <div className={`${listingStyles.container} ${listingStyles.content}`}>
          {!query ? (
            <p className={eventListingStyles.empty}>
              Enter a product or event name in the header search field to see matching results.
            </p>
          ) : (
            <>
              <div className={styles.resultOverview}>
                <strong>{totalResults} {totalResults === 1 ? "result" : "results"}</strong>
                <span>
                  {productResults.length} {productResults.length === 1 ? "product" : "products"}
                  {" · "}
                  {events.length} {events.length === 1 ? "event" : "events"}
                </span>
              </div>

              {productResults.length ? (
                <section className={styles.section} aria-labelledby="product-results-title">
                  <div className={styles.sectionHeading}>
                    <h2 id="product-results-title">Products</h2>
                    <Link href={`/products?q=${encodeURIComponent(query)}`}>
                      Browse products <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                  <div className={productListingStyles.grid}>
                    {productResults.map((product) => (
                      <ProductCard key={product.id} product={product} showCategory />
                    ))}
                  </div>
                </section>
              ) : null}

              {events.length ? (
                <section className={styles.section} aria-labelledby="event-results-title">
                  <div className={styles.sectionHeading}>
                    <h2 id="event-results-title">Events</h2>
                    <Link href="/events?view=all">
                      Browse events <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                  <ul className={eventListingStyles.grid}>
                    {events.map((event) => <EventSearchCard key={event.id} event={event} />)}
                  </ul>
                </section>
              ) : null}

              {eventSearchError ? (
                <p className={eventListingStyles.error} role="status">
                  Event results are temporarily unavailable. Product matches are still shown.
                </p>
              ) : null}

              {totalResults === 0 ? (
                <p className={eventListingStyles.empty}>
                  No products or published events matched “{query}”. Try another name.
                </p>
              ) : null}
            </>
          )}
        </div>
      </main>
      <CustomerFooter />
    </div>
  );
}
