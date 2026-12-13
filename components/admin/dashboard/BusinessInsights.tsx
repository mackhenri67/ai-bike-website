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
                    Management follow-ups based on sustained changes in sales and event engagement. Product-level stock and capacity details stay in their dedicated panels.
                  </p>
                </div>
                <span className={styles.recommendationCount}>
                  {data.recommendations.length} {data.recommendations.length === 1 ? "suggestion" : "suggestions"}
                </span>
              </div>
    
              {data.recommendations.length ? (
                <div className={`${styles.recommendationGrid}${[2, 4].includes(data.recommendations.length) ? " " + styles.recommendationGridTwoColumn : ""}`}>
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
                <>
                  <p className={styles.recommendationEmpty}>
                    No sales or event-engagement trend has crossed the current review thresholds. Continue routine checks on stock replenishment, upcoming-event capacity, and customer questions; new recommendations will appear here when the recorded trends call for management review.
                  </p>
                  <div className={styles.recommendationEmptyActions}>
                    <Link href="#dashboard-priority-actions">Review priority actions</Link>
                    <Link href="#dashboard-insights-performance">Review business insights</Link>
                  </div>
                </>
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
  const salesMetrics = [
    { label: "Product sales", value: formatPeso(data.salesPerformance.current.productSales), detail: comparisonLabel(data.salesPerformance.current.productSales, data.salesPerformance.previous.productSales) + " vs previous 30 days" },
    { label: "Custom build sales", value: formatPeso(data.salesPerformance.current.customBuildSales), detail: data.salesPerformance.current.customBuildOrders + " build orders · " + comparisonLabel(data.salesPerformance.current.customBuildSales, data.salesPerformance.previous.customBuildSales) },
    { label: "Labor revenue", value: formatPeso(data.salesPerformance.current.laborRevenue), detail: comparisonLabel(data.salesPerformance.current.laborRevenue, data.salesPerformance.previous.laborRevenue) + " vs previous 30 days" },
      ];

  return (
    <section id="dashboard-insights-performance" className={styles.section} aria-label="Business insights">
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
        <>
        <div className={styles.salesMix} aria-label="Sales breakdown for the last 30 days">
          {salesMetrics.map((metric) => (
            <article className={styles.salesMetric} key={metric.label}>
              <span>{metric.label}</span><strong>{metric.value}</strong><small>{metric.detail}</small>
            </article>
          ))}
        </div>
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

            <div className={styles.stockAlertGrid} aria-label="Inventory alert counts">
              <div className={styles.stockAlertWarning}><strong>{data.inventory.warningStock}</strong><span>Warning</span><small>5–9 available</small></div>
              <div className={styles.stockAlertLow}><strong>{data.inventory.lowStock}</strong><span>Low stock</span><small>1–4 available</small></div>
              <div className={styles.stockAlertOut}><strong>{data.inventory.outOfStock}</strong><span>Out of stock</span><small>0 available</small></div>
            </div>
            <div className={styles.restockSection}>
              <div className={styles.subsectionHeading}><h4>Inventory alerts &amp; replenishment</h4><span>{data.inventory.replenishment.length} to review</span></div>
              <p>Priority is based on available stock and units sold during the last 30 days.</p>
              {data.inventory.replenishment.length ? (
                <>
                  <div className={styles.restockList}>
                  {data.inventory.replenishment.slice(0, 5).map((item) => (
                    <div className={styles.restockRow} key={item.id}>
                      <div className={styles.restockProduct}>
                        <strong title={item.name}>{item.name}</strong>
                        <small>{item.availableStock} available · {item.quantitySold} sold in 30 days{item.estimatedDaysOfStock !== null ? " · about " + item.estimatedDaysOfStock + " days of stock" : ""}</small>
                      </div>
                      <div className={styles.restockAction}>
                        <span className={styles.stockAlertBadge + " " + (item.stockStatus === "out" ? styles.stockBadgeOut : item.stockStatus === "low" ? styles.stockBadgeLow : item.stockStatus === "warning" ? styles.stockBadgeWarning : styles.stockBadgeDemand)}>
                          {item.stockStatus === "out" ? "Out" : item.stockStatus === "low" ? "Low" : item.stockStatus === "warning" ? "Warning" : "Demand"}
                        </span>
                        <strong>{item.suggestedQuantity === null ? "Review demand" : item.suggestedQuantity > 0 ? "Top up " + item.suggestedQuantity : "No top-up needed"}</strong>
                        <Link href="/admin/products">Manage</Link>
                      </div>
                    </div>
                  ))}
                </div>
                  {data.inventory.replenishment.length > 5 ? (
                    <Link className={styles.restockMore} href="/admin/products">
                      View all {data.inventory.replenishment.length} flagged products <span aria-hidden="true">→</span>
                    </Link>
                  ) : null}
                </>
              ) : <p className={styles.restockEmpty}>No products currently need inventory attention.</p>}
            </div>
            <p className={styles.note}>Suggested quantities estimate approximately 45 days of stock using the last 30 days of sales. Products without recent sales are flagged for review instead of receiving an assumed order quantity. Recommendations do not create purchase orders.</p>

            <section className={styles.topProducts} aria-labelledby="top-products-heading">
              <div className={styles.topProductsHeader}>
                <div>
                  <span className={styles.topProductsEyebrow}>PRODUCT SALES RANKING</span>
                  <h4 id="top-products-heading">Top 5 best-selling products</h4>
                  <p>Ranked by total units sold in the last 30 days, including retail purchases and parts used in custom builds.</p>
                </div>
              </div>
              {data.products.length ? (
                <>
                  <div className={styles.topProductsColumns} aria-hidden="true">
                    <span>Rank</span>
                    <span>Product</span>
                    <span>Units sold</span>
                    <span>Retail revenue</span>
                  </div>
                  <div className={styles.topProductsList}>
                    {data.products.map((product, index) => {
                      const barWidth =
                        Math.max(5, Math.round((product.quantitySold / topProductQuantity) * 100)) +
                        "%";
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
                            {product.retailQuantitySold > 0 ? (
                              <>
                                <strong>{formatPeso(product.revenue)}</strong>
                                {product.customBuildQuantitySold > 0 ? <small>Retail revenue only</small> : null}
                              </>
                            ) : (
                              <span>Included in custom-build sales</span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className={styles.topProductsEmpty}>No product sales recorded in the last 30 days.</p>
              )}
            </section>

            {data.slowMoving.length ? (
              <details className={styles.secondaryDetails}>
                <summary>
                  <span>Slow-moving stock</span>
                  <small>{data.slowMoving.length} products</small>
                </summary>
                <p>Items with available stock and two or fewer sales in the last 30 days.</p>
                <div className={styles.chips}>
                  {data.slowMoving.map((product) => (
                    <span key={product.id}>
                      {product.name} <b>{product.quantitySold} sold</b>
                    </span>
                  ))}
                </div>
              </details>
            ) : null}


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
        </>
      )}



      <p className={styles.disclaimer}>
        Insights summarize recorded transactions and current catalog data. They describe observed activity and do not predict future demand.
      </p>
    </section>
  );
}
