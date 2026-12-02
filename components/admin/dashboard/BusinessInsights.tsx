import Link from "next/link";
import { formatPeso } from "@/components/customer/data";
import type { BusinessInsightsData } from "@/lib/data/admin/business-insights";
import styles from "./BusinessInsights.module.css";

function eventDate(value: string) {
  return new Date(value).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

export default function BusinessInsights({ data }: { data: BusinessInsightsData }) {
  return (
    <section className={styles.section} aria-label="Business insights">
      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.heading}>Business Insights</h2>
          <p className={styles.description}>Sales, inventory, and event activity from the last 30 days, alongside current stock and upcoming events.</p>
        </div>
        <span className={styles.period}>30-day view</span>
      </div>
      {data.error ? <p className={styles.error}>{data.error}</p> : (
        <div className={styles.grid}>
          <article className={styles.panel}>
            <div className={styles.panelHeader}><div><h3>Product performance</h3><p>Best-selling products by quantity</p></div><Link href="/admin/products">Manage products</Link></div>
            {data.products.length ? <div className={styles.rows}>{data.products.map((product, index) => (
              <div className={styles.productRow} key={product.id}>
                <span className={styles.rank}>{index + 1}</span>
                <div className={styles.productInfo}><strong>{product.name}</strong><span>{product.quantitySold} sold · {formatPeso(product.revenue)} revenue</span></div>
              </div>
            ))}</div> : <p className={styles.empty}>No product sales recorded in the last 30 days.</p>}
            {data.slowMoving.length ? <div className={styles.subsection}><h4>Slow-moving stock</h4><p>Products with stock available and two or fewer sales in the period.</p><div className={styles.chips}>{data.slowMoving.map((product) => <span key={product.id}>{product.name} <b>{product.quantitySold} sold</b></span>)}</div></div> : null}
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><div><h3>Inventory insights</h3><p>Current stock compared with recent sales</p></div><Link href="/admin/products">View inventory</Link></div>
            <div className={styles.inventoryStats}>
              <div><strong>{data.inventory.lowStock}</strong><span>Low-stock products</span></div>
              <div><strong>{data.inventory.outOfStock}</strong><span>Out of stock</span></div>
            </div>
            {data.inventory.fastSellingLowStock.length ? <div className={styles.recommendations}><h4>Restock priority</h4>{data.inventory.fastSellingLowStock.map((product) => <div className={styles.recommendation} key={product.id}><span><b>{product.name}</b><small>{product.quantitySold} sold in 30 days · {product.availableStock} available</small></span><em>Review restock</em></div>)}</div> : <p className={styles.positive}>No fast-selling products are currently below five available units.</p>}
            <p className={styles.note}>Stock counts include available variants where variant stock is configured. Restock prompts are advisory, not purchase orders.</p>
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><div><h3>Event performance</h3><p>Paid registrations in the last 30 days</p></div><Link href="/admin/registrations">View registrations</Link></div>
            {data.events.length ? <div className={styles.rows}>{data.events.map((event) => <div className={styles.eventRow} key={event.id}><div className={styles.eventInfo}><strong>{event.title}</strong><span>{event.registrations} registrations · {formatPeso(event.revenue)}</span><small>{event.categoryBreakdown.map((category) => `${category.name}: ${category.count}`).join(" · ")}</small></div></div>)}</div> : <p className={styles.empty}>No paid event registrations recorded in the last 30 days.</p>}
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}><div><h3>Upcoming event capacity</h3><p>Published events with future dates</p></div><Link href="/admin/events">Manage events</Link></div>
            {data.upcomingEvents.length ? <div className={styles.rows}>{data.upcomingEvents.map((event) => { const capacity = Math.max(0, event.capacity); const booked = Math.max(0, event.slotsBooked); const percent = capacity ? Math.min(100, Math.round(booked / capacity * 100)) : 0; return <div className={styles.capacityRow} key={event.id}><div className={styles.capacityTop}><strong>{event.title}</strong><span>{booked}/{capacity || "—"} slots</span></div><div className={styles.track}><span style={{ width: `${percent}%` }} /></div><small>{eventDate(event.eventDate)} · {capacity ? `${Math.max(0, capacity - booked)} slots remaining` : "No capacity limit set"}</small></div>; })}</div> : <p className={styles.empty}>There are no upcoming published events.</p>}
          </article>
        </div>
      )}
      <p className={styles.disclaimer}>Insights are calculated from recorded transactions and current catalog data. They describe observed activity and do not predict future demand.</p>
    </section>
  );
}
