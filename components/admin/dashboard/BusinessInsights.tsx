import Link from "next/link";
import { formatPeso } from "@/components/customer/data";
import type { BusinessInsightsData } from "@/lib/data/admin/business-insights";
import styles from "./BusinessInsights.module.css";

function eventDate(value: string) {
  return new Date(value).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function comparisonLabel(current: number, previous: number) {
  if (previous === 0) return current > 0 ? "New activity" : "No change";
  const change = ((current - previous) / previous) * 100;
  const direction = change > 0 ? "↑ " : change < 0 ? "↓ " : "";
  return direction + Math.abs(change).toFixed(1) + "%";
}

export function BusinessRecommendations({
  data,
}: {
  data: BusinessInsightsData;
}) {
  if (data.error) return null;

  return (
    <section className={styles.decisionSupport} aria-label="Business decision recommendations">
              <div className={styles.decisionHeader}>
                <div>
                  <span className={styles.panelEyebrow}>ACTIONABLE RECOMMENDATIONS</span>
                  <h3>Recommended actions for management</h3>
                  <p>
                    Suggested next steps based on recent sales, current inventory, and upcoming event capacity.
                  </p>
                </div>
                <span className={styles.recommendationCount}>
                  {data.recommendations.length} {data.recommendations.length === 1 ? "suggestion" : "suggestions"}
                </span>
              </div>
    
              {data.recommendations.length ? (
                <div className={styles.recommendationGrid}>
                  {data.recommendations.map((recommendation) => (
                    <article className={styles.recommendationCard} key={recommendation.id}>
                      <div className={styles.recommendationTop}>
                        <span className={styles.recommendationCategory}>
                          {recommendation.category}
                        </span>
                        <span
                          className={
                            styles.recommendationLevel +
                            " " +
                            (recommendation.level === "urgent"
                              ? styles.levelUrgent
                              : recommendation.level === "review"
                                ? styles.levelReview
                                : styles.levelOpportunity)
                          }
                        >
                          {recommendation.level === "urgent"
                            ? "Urgent"
                            : recommendation.level === "review"
                              ? "Review"
                              : "Opportunity"}
                        </span>
                      </div>
                      <h4>{recommendation.title}</h4>
                      <p>{recommendation.detail}</p>
                      <small>{recommendation.evidence}</small>
                      <Link href={recommendation.href}>
                        Review details <span aria-hidden="true">↗</span>
                      </Link>
                    </article>
                  ))}
                </div>
              ) : (
                <p className={styles.recommendationEmpty}>
                  No immediate inventory or event actions are suggested by the available data.
                </p>
              )}
              <p className={styles.recommendationFootnote}>
                Recommendations are rule-based decision aids, not automatic purchasing or event changes. Review the supporting figures before acting.
              </p>
            </section>
  );
}

export function UpcomingEventCapacity({
  data,
}: {
  data: BusinessInsightsData;
}) {
  return (
    <article className={`${styles.panel} ${styles.eventPanel}`} aria-label="Upcoming event capacity">
      <div className={styles.panelHeader}>
        <div>
          <span className={styles.panelEyebrow}>EVENT SCHEDULE</span>
          <h3>Upcoming events</h3>
          <p>Next published events and their registration capacity</p>
        </div>
        <Link href="/admin/events">Manage events <span aria-hidden="true">↗</span></Link>
      </div>

      {data.error ? (
        <p className={styles.error}>{data.error}</p>
      ) : data.upcomingEvents.length ? (
        <div className={styles.capacityList}>
          {data.upcomingEvents.map((event) => {
            const capacity = Math.max(0, event.capacity);
            const booked = Math.max(0, event.slotsBooked);
            const percent = capacity
              ? Math.min(100, Math.round((booked / capacity) * 100))
              : 0;
            const capacityState = !capacity
              ? "unlimited"
              : percent >= 100
                ? "full"
                : percent >= 90
                  ? "critical"
                  : percent >= 70
                    ? "warning"
                    : "good";
            const capacityLabel =
              capacityState === "full" ? "Full"
                : capacityState === "critical" ? "Almost full"
                  : capacityState === "warning" ? "Filling up"
                    : capacityState === "good" ? "Plenty of slots" : "No limit";
            const capacityStateClass =
              capacityState === "full" || capacityState === "critical"
                ? styles.capacityCritical
                : capacityState === "warning"
                  ? styles.capacityWarning
                  : capacityState === "good"
                    ? styles.capacityGood
                    : styles.capacityUnlimited;
            const capacityFillClass =
              capacityState === "full" || capacityState === "critical"
                ? styles.capacityFillCritical
                : capacityState === "warning"
                  ? styles.capacityFillWarning
                  : styles.capacityFillGood;
            return (
              <div className={styles.capacityRow} key={event.id}>
                <div className={styles.capacityTop}>
                  <strong title={event.title}>{event.title}</strong>
                  <div className={styles.capacityMeta}>
                    <span className={capacityStateClass}>{capacityLabel}</span>
                    <small>{booked}/{capacity || "—"} slots</small>
                  </div>
                </div>
                <div
                  className={styles.capacityTrack}
                  role="progressbar"
                  aria-label={event.title + " registration capacity"}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                >
                  <span className={capacityFillClass} style={{ width: percent + "%" }} />
                </div>
                <div className={styles.capacityFoot}>
                  <small>{eventDate(event.eventDate)}</small>
                  <small>
                    {capacity
                      ? Math.max(0, capacity - booked) + " slots remaining · " + percent + "% filled"
                      : "No capacity limit"}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className={styles.empty}>There are no upcoming published events.</p>
      )}
    </article>
  );
}

export default function BusinessInsights({
  data,
}: {
  data: BusinessInsightsData;
}) {
  const topProductQuantity = Math.max(
    1,
    ...data.products.map((product) => product.quantitySold),
  );
  const paidRegistrations = data.eventComparison.currentRegistrations;
  const eventRevenue = data.eventComparison.currentRevenue;

  return (
    <section className={styles.section} aria-label="Business insights">
      <div className={styles.sectionHeader}>
        <div>
          <p className={styles.eyebrow}>BUSINESS INTELLIGENCE</p>
          <h2 className={styles.heading}>Insights &amp; performance</h2>
          <p className={styles.description}>
            Review product movement, stock availability, and historical event performance.
          </p>
        </div>
        <span className={styles.period}>
          <span className={styles.periodDot} />
          Last 30 days
        </span>
      </div>

      {data.error ? (
        <p className={styles.error}>{data.error}</p>
      ) : (
        <div className={styles.grid}>
          <article className={`${styles.panel} ${styles.inventoryPanel}`}>
            <div className={styles.panelHeader}>
              <div>
                <span className={styles.panelEyebrow}>PRODUCTS &amp; STOCK</span>
                <h3>Product &amp; inventory performance</h3>
                <p>Top sellers, slow-moving stock, and current availability</p>
              </div>
              <Link href="/admin/products">Manage products <span aria-hidden="true">↗</span></Link>
            </div>

            {data.products.length ? (
              <div className={styles.productList}>
                {data.products.map((product, index) => {
                  const barWidth =
                    Math.max(5, Math.round((product.quantitySold / topProductQuantity) * 100)) +
                    "%";
                  return (
                    <div className={styles.productRow} key={product.id}>
                      <span className={styles.rank}>{String(index + 1).padStart(2, "0")}</span>
                      <div className={styles.productMain}>
                        <div className={styles.productTop}>
                          <strong title={product.name}>{product.name}</strong>
                          <span>{product.quantitySold} sold</span>
                        </div>
                        <div className={styles.productTrack}>
                          <span style={{ width: barWidth }} />
                        </div>
                      </div>
                      <strong className={styles.productRevenue}>
                        {formatPeso(product.revenue)}
                      </strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className={styles.empty}>No product sales recorded in the last 30 days.</p>
            )}

            {data.slowMoving.length ? (
              <div className={styles.subsection}>
                <div className={styles.subsectionHeading}>
                  <h4>Slow-moving stock</h4>
                  <span>{data.slowMoving.length} products</span>
                </div>
                <p>Items with available stock and two or fewer sales in this period.</p>
                <div className={styles.chips}>
                  {data.slowMoving.map((product) => (
                    <span key={product.id}>
                      {product.name} <b>{product.quantitySold} sold</b>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div className={styles.stockStatus + " " + (data.inventory.outOfStock > 0 ? styles.stockStatusAlert : styles.stockStatusHealthy)}>
              <span className={styles.stockStatusIcon} aria-hidden="true">{data.inventory.outOfStock > 0 ? "!" : "✓"}</span>
              <div>
                <strong>{data.inventory.outOfStock}</strong>
                <span>{data.inventory.outOfStock > 0 ? "Products currently out of stock" : "No products currently out of stock"}</span>
              </div>
              <Link href="/admin/products">Review inventory <span aria-hidden="true">↗</span></Link>
            </div>
            <p className={styles.note}>
              Stock counts include available variants where variant stock is configured. Low-stock totals are shown in the overview above.
            </p>
          </article>

          <article className={`${styles.panel} ${styles.eventPanel}`}>
            <div className={styles.panelHeader}>
              <div>
                <span className={styles.panelEyebrow}>COMMUNITY</span>
                <h3>Event performance</h3>
                <p>Paid registrations recorded in the last 30 days</p>
              </div>
              <Link href="/admin/registrations">View registrations <span aria-hidden="true">↗</span></Link>
            </div>

            <div className={styles.eventTotals}>
              <div>
                <strong>{paidRegistrations}</strong>
                <span>Paid registrations · last 30 days</span>
              </div>
              <div>
                <strong>{formatPeso(eventRevenue)}</strong>
                <span>Ticket revenue · last 30 days</span>
              </div>
            </div>
            <div className={styles.eventComparison}>
              <span>Compared with the previous 30 days</span>
              <strong>
                {comparisonLabel(
                  data.eventComparison.currentRegistrations,
                  data.eventComparison.previousRegistrations,
                )}
              </strong>
              <small>
                {data.eventComparison.previousRegistrations} paid registrations ·{" "}
                {formatPeso(data.eventComparison.previousRevenue)} ticket revenue in the previous period
              </small>
            </div>

            {data.events.length ? (
              <div className={styles.eventList}>
                {data.events.map((event) => (
                  <div className={styles.eventRow} key={event.id}>
                    <span className={styles.eventMark} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3.5" y="5" width="17" height="15" rx="2" />
                        <path d="M7.5 3v4M16.5 3v4M3.5 10h17" />
                      </svg>
                    </span>
                    <div className={styles.eventInfo}>
                      <strong>{event.title}</strong>
                      <span>
                        {event.registrations} registrations · {formatPeso(event.revenue)}
                      </span>
                      {event.categoryBreakdown.length ? (
                        <small>
                          {event.categoryBreakdown
                            .map((category) => category.name + ": " + category.count)
                            .join(" · ")}
                        </small>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.empty}>No paid event registrations recorded in the last 30 days.</p>
            )}
          </article>


        </div>
      )}



      <p className={styles.disclaimer}>
        Insights summarize recorded transactions and current catalog data. They describe observed activity and do not predict future demand.
      </p>
    </section>
  );
}
