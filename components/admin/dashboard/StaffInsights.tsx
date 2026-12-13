import Link from "next/link";
import type { EventInsight, ProductInsight } from "@/lib/data/admin/business-insights";
import styles from "./BusinessInsights.module.css";

type StaffProduct = Pick<
  ProductInsight,
  "id" | "name" | "quantitySold" | "retailQuantitySold" | "customBuildQuantitySold" | "availableStock"
>;

type StaffEvent = Pick<EventInsight, "id" | "title" | "registrations" | "categoryBreakdown">;

type StaffInsightsProps = {
  error: string | null;
  products: StaffProduct[];
  inventory: { warningStock: number; lowStock: number; outOfStock: number };
  events: StaffEvent[];
  upcomingEvents: { id: string; title: string; capacity: number; slotsBooked: number; eventDate: string }[];
  paidRegistrations: number;
  previousPaidRegistrations: number;
};

function eventDate(value: string) {
  return new Date(value).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  });
}

function comparisonLabel(current: number, previous: number) {
  if (previous === 0) return current > 0 ? "New activity" : "No change";
  const change = ((current - previous) / previous) * 100;
  const direction = change > 0 ? "↑ " : change < 0 ? "↓ " : "";
  return direction + Math.abs(change).toFixed(1) + "%";
}

function stockState(stock: number) {
  if (stock <= 0) return { label: "Out of stock", badge: styles.stockBadgeOut };
  if (stock <= 4) return { label: "Low stock", badge: styles.stockBadgeLow };
  if (stock <= 9) return { label: "Warning", badge: styles.stockBadgeWarning };
  return { label: "In stock", badge: styles.stockBadgeDemand };
}

export default function StaffInsights({
  error,
  products,
  inventory,
  events,
  upcomingEvents,
  paidRegistrations,
  previousPaidRegistrations,
}: StaffInsightsProps) {
  const topProductQuantity = Math.max(1, ...products.map((product) => product.quantitySold));

  return (
    <section className={styles.section} aria-label="Staff insights and performance">
      <div className={styles.sectionHeader}>
        <div>
          <p className={styles.eyebrow}>STORE KNOWLEDGE</p>
          <h2 className={styles.heading}>Insights &amp; performance</h2>
          <p className={styles.description}>
            Product demand, current availability, recent event activity, and upcoming rides to help staff answer customer questions.
          </p>
        </div>
        <span className={styles.period}>
          <span className={styles.periodDot} />
          Last 30 days
        </span>
      </div>

      {error ? (
        <p className={styles.error}>{error}</p>
      ) : (
        <div className={styles.grid}>
          <article className={`${styles.panel} ${styles.inventoryPanel}`}>
            <div className={styles.panelHeader}>
              <div>
                <span className={styles.panelEyebrow}>PRODUCTS &amp; STOCK</span>
                <h3>Product demand and availability</h3>
                <p>Best sellers and current stock levels for customer enquiries.</p>
              </div>
              <Link href="/admin/products">Browse catalogue <span aria-hidden="true">↗</span></Link>
            </div>

            <div className={styles.stockAlertGrid} aria-label="Current stock alerts">
              <div className={styles.stockAlertWarning}>
                <strong>{inventory.warningStock}</strong><span>Warning</span><small>5–9 available</small>
              </div>
              <div className={styles.stockAlertLow}>
                <strong>{inventory.lowStock}</strong><span>Low stock</span><small>1–4 available</small>
              </div>
              <div className={styles.stockAlertOut}>
                <strong>{inventory.outOfStock}</strong><span>Out of stock</span><small>0 available</small>
              </div>
            </div>

            <section className={styles.topProducts} aria-label="Best-selling products">
              <div className={styles.topProductsHeader}>
                <div>
                  <span className={styles.topProductsEyebrow}>PRODUCT SALES RANKING</span>
                  <h4>Top 5 best-selling products</h4>
                  <p>Ranked by units recorded in retail orders and custom builds during the last 30 days.</p>
                </div>
              </div>

              {products.length ? (
                <>
                  <div className={styles.topProductsColumns} aria-hidden="true">
                    <span>Rank</span><span>Product</span><span>Units sold</span><span>Current stock</span>
                  </div>
                  <div className={styles.topProductsList}>
                    {products.map((product, index) => {
                      const barWidth = Math.max(5, Math.round((product.quantitySold / topProductQuantity) * 100)) + "%";
                      const stock = stockState(product.availableStock);
                      return (
                        <article className={styles.topProductRow} key={product.id}>
                          <span className={styles.topProductRank}>{String(index + 1).padStart(2, "0")}</span>
                          <div className={styles.topProductMain}>
                            <strong title={product.name}>{product.name}</strong>
                            <div className={styles.topProductTrack}>
                              <span style={{ width: barWidth }} />
                            </div>
                            <small>
                              {product.retailQuantitySold} retail
                              {product.customBuildQuantitySold > 0
                                ? " · " + product.customBuildQuantitySold + " used in custom builds"
                                : " · no custom-build units"}
                            </small>
                          </div>
                          <div className={styles.topProductUnits}>
                            <strong>{product.quantitySold.toLocaleString("en-PH")}</strong>
                            <span>units</span>
                          </div>
                          <div className={styles.topProductRevenue}>
                            <span className={styles.stockAlertBadge + " " + stock.badge}>{stock.label}</span>
                            <small>{product.availableStock.toLocaleString("en-PH")} available</small>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className={styles.topProductsEmpty}>No product sales have been recorded in the last 30 days.</p>
              )}
            </section>
            <p className={styles.note}>
              Sales ranking includes parts recorded in custom builds, so popular components are visible even when customers buy them as part of a complete bicycle.
            </p>
          </article>

          <article className={`${styles.panel} ${styles.eventPanel}`}>
            <div className={styles.panelHeader}>
              <div>
                <span className={styles.panelEyebrow}>COMMUNITY</span>
                <h3>Event activity and schedule</h3>
                <p>Recent paid sign-ups and the next published community events.</p>
              </div>
              <Link href="/admin/events?tab=signups">View sign-ups <span aria-hidden="true">↗</span></Link>
            </div>

            <div className={styles.eventTotals}>
              <div>
                <strong>{paidRegistrations.toLocaleString("en-PH")}</strong>
                <span>Paid sign-ups · last 30 days</span>
              </div>
              <div>
                <strong>{upcomingEvents.length.toLocaleString("en-PH")}</strong>
                <span>Upcoming published events</span>
              </div>
            </div>
            <div className={styles.eventComparison}>
              <span>Paid sign-ups compared with the previous 30 days</span>
              <strong>{comparisonLabel(paidRegistrations, previousPaidRegistrations)}</strong>
              <small>{previousPaidRegistrations.toLocaleString("en-PH")} paid sign-ups in the previous period</small>
            </div>

            <div className={styles.rankingHeader}>
              <div>
                <h4>Recent event activity</h4>
                <p>Events with the most paid registrations during the last 30 days.</p>
              </div>
            </div>
            {events.length ? (
              <div className={styles.eventList}>
                {events.map((event) => (
                  <div className={styles.eventRow} key={event.id}>
                    <span className={styles.eventMark} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3.5" y="5" width="17" height="15" rx="2" />
                        <path d="M7.5 3v4M16.5 3v4M3.5 10h17" />
                      </svg>
                    </span>
                    <div className={styles.eventInfo}>
                      <strong>{event.title}</strong>
                      <span>{event.registrations.toLocaleString("en-PH")} paid sign-ups</span>
                      {event.categoryBreakdown.length ? (
                        <small>{event.categoryBreakdown.map((category) => category.name + ": " + category.count).join(" · ")}</small>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.empty}>No paid event sign-ups recorded in the last 30 days.</p>
            )}

            <div className={styles.restockSection}>
              <div className={styles.subsectionHeading}>
                <h4>Upcoming events</h4><span>{upcomingEvents.length} scheduled</span>
              </div>
              {upcomingEvents.length ? (
                <div className={styles.capacityList}>
                  {upcomingEvents.map((event) => {
                    const capacity = Math.max(0, event.capacity);
                    const booked = Math.max(0, event.slotsBooked);
                    const percent = capacity ? Math.min(100, Math.round((booked / capacity) * 100)) : 0;
                    const state = !capacity ? "unlimited" : percent >= 100 ? "critical" : percent >= 90 ? "critical" : percent >= 70 ? "warning" : "good";
                    const label = state === "critical" ? (percent >= 100 ? "Full" : "Almost full")
                      : state === "warning" ? "Filling up" : state === "good" ? "Plenty of slots" : "No limit";
                    const statusClass = state === "critical" ? styles.capacityCritical
                      : state === "warning" ? styles.capacityWarning
                        : state === "good" ? styles.capacityGood : styles.capacityUnlimited;
                    const fillClass = state === "critical" ? styles.capacityFillCritical
                      : state === "warning" ? styles.capacityFillWarning : styles.capacityFillGood;
                    return (
                      <div className={styles.capacityRow} key={event.id}>
                        <div className={styles.capacityTop}>
                          <strong title={event.title}>{event.title}</strong>
                          <div className={styles.capacityMeta}>
                            <span className={statusClass}>{label}</span>
                            <small>{booked}/{capacity || "—"} slots</small>
                          </div>
                        </div>
                        <div className={styles.capacityTrack} role="progressbar" aria-label={event.title + " registration capacity"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                          <span className={fillClass} style={{ width: percent + "%" }} />
                        </div>
                        <div className={styles.capacityFoot}>
                          <small>{eventDate(event.eventDate)}</small>
                          <small>{capacity ? Math.max(0, capacity - booked) + " slots remaining · " + percent + "% filled" : "No capacity limit"}</small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className={styles.restockEmpty}>There are no upcoming published events.</p>
              )}
            </div>
          </article>
        </div>
      )}

      <p className={styles.disclaimer}>
        Product rankings and event counts summarize recorded store activity. Use the catalogue and Events workspace to confirm the latest details before making customer commitments.
      </p>
    </section>
  );
}
