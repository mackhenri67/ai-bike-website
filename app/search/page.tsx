import type { Metadata } from "next";
import Link from "next/link";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import ProductCard from "@/components/customer/ProductCard";
import { searchCatalogProducts } from "@/lib/products";
import { searchPublishedEvents } from "@/lib/data/customer/events";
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
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  });
}

function formatPeso(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(value);
}

export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);

  let productResults = await Promise.resolve([] as Awaited<ReturnType<typeof searchCatalogProducts>> extends (infer T)[] | null ? T[] : never[]);
  let events: NonNullable<Awaited<ReturnType<typeof searchPublishedEvents>>["data"]> = [];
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
      <CustomerHeader initialQuery={query} />
      <main className={styles.main}>
        <div className={styles.container}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>LNR CYCLE CENTER</p>
            <h1>Search results</h1>
            {query ? (
              <p>
                Showing matches for <strong>“{query}”</strong> in product names and event titles.
              </p>
            ) : (
              <p>Search the product catalogue and published events by name.</p>
            )}
          </div>

          {!query ? (
            <div className={styles.emptyState}>
              <strong>What are you looking for?</strong>
              <span>Enter a product or event name in the header search bar.</span>
            </div>
          ) : (
            <>
              <div className={styles.resultSummary}>
                <strong>{totalResults}</strong>
                <span>{totalResults === 1 ? "result" : "results"} found</span>
                <span className={styles.summaryBreakdown}>
                  {productResults.length} {productResults.length === 1 ? "product" : "products"} · {events.length} {events.length === 1 ? "event" : "events"}
                </span>
              </div>

              {productResults.length ? (
                <section className={styles.section} aria-labelledby="product-results-title">
                  <div className={styles.sectionHeading}>
                    <div>
                      <h2 id="product-results-title">Products</h2>
                      <p>Matching product names</p>
                    </div>
                    <Link href={"/products?q=" + encodeURIComponent(query)}>Open product catalogue <span aria-hidden="true">→</span></Link>
                  </div>
                  <div className={styles.productGrid}>
                    {productResults.map((product) => (
                      <ProductCard key={product.id} product={product} showCategory />
                    ))}
                  </div>
                </section>
              ) : null}

              {events.length ? (
                <section className={styles.section} aria-labelledby="event-results-title">
                  <div className={styles.sectionHeading}>
                    <div>
                      <h2 id="event-results-title">Events</h2>
                      <p>Matching published event titles</p>
                    </div>
                    <Link href="/events?view=all">View all events <span aria-hidden="true">→</span></Link>
                  </div>
                  <div className={styles.eventGrid}>
                    {events.map((event) => (
                      <Link key={event.id} href={"/events/" + event.slug} className={styles.eventCard}>
                        <div className={styles.eventImageWrap}>
                          {event.banner_image_url ? (
                            <img src={event.banner_image_url} alt="" className={styles.eventImage} />
                          ) : (
                            <span className={styles.eventFallback}>LNR</span>
                          )}
                          <span className={styles.eventCategory}>{event.category}</span>
                        </div>
                        <div className={styles.eventBody}>
                          <h3>{event.title}</h3>
                          <p>{formatEventDate(event.event_date)} · {event.location}</p>
                          <div className={styles.eventFooter}>
                            <strong>{Number(event.price) > 0 ? formatPeso(Number(event.price)) : "Free"}</strong>
                            <span>View event <span aria-hidden="true">→</span></span>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}

              {eventSearchError ? (
                <p className={styles.notice} role="status">Event results are temporarily unavailable. Product matches are still shown.</p>
              ) : null}

              {totalResults === 0 ? (
                <div className={styles.emptyState}>
                  <strong>No products or events found</strong>
                  <span>Try another name. Search matches names only, not descriptions.</span>
                </div>
              ) : null}
            </>
          )}
        </div>
      </main>
      <CustomerFooter />
    </div>
  );
}
