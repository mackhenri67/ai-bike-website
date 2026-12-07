"use client";

import { useEffect, useState } from "react";
import styles from "./RevenueDetailsPanel.module.css";

type Details = {
  summary: { productSales: number; customBuildSales: number; laborRevenue: number; ticketSales: number; totalSales: number };
  bestProducts: { name: string; quantity: number; revenue: number }[];
  dailyBreakdown: { date: string; productSales: number; customBuildSales: number; laborRevenue: number; ticketSales: number; totalSales: number; transactions: { name: string; type: string; quantity: number; amount: number }[] }[];
};
const peso = (value: number) => `₱${Number(value || 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

export default function RevenueDetailsPanel({ period, label }: { period: string; label: string }) {
  const [data, setData] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch("/api/admin/dashboard/revenue-details?period=" + period, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || "Revenue details could not be loaded.");
        return result as Details;
      })
      .then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Revenue details could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period]);

  return <section className={styles.section} aria-label="Detailed revenue breakdown">
    <div className={styles.heading}><div><h3>Revenue Breakdown</h3><p>Recorded revenue by source for {label.toLowerCase()}.</p></div><span>{label}</span></div>
    {loading ? <p className={styles.message}>Loading revenue breakdown…</p> : error ? <p className={styles.error}>{error}</p> : data ? <>
      <div className={styles.cards}>
        <div><span>Total Revenue</span><strong>{peso(data.summary.totalSales)}</strong></div>
        <div><span>Product Sales</span><strong>{peso(data.summary.productSales)}</strong></div>
        <div><span>Custom Build Sales</span><strong>{peso(data.summary.customBuildSales)}</strong></div>
        <div><span>Labor Revenue</span><strong>{peso(data.summary.laborRevenue)}</strong></div>
        <div><span>Event Ticket Sales</span><strong>{peso(data.summary.ticketSales)}</strong></div>
      </div>
      <div className={styles.columns}>
        <div className={styles.panel}>
          <div className={styles.panelHead}><div><h4>Best-Selling Products</h4><p>Ranked by units sold · {label.toLowerCase()}</p></div></div>
          {data.bestProducts.length ? <ol className={styles.products}>{data.bestProducts.map((product, index) => <li key={product.name + index}>
            <span className={styles.rank}>{index + 1}</span><b>{product.name}</b><span>{product.quantity} sold</span><strong>{peso(product.revenue)}</strong>
          </li>)}</ol> : <p className={styles.message}>No product sales in this date range.</p>}
        </div>
        <div className={styles.panel}>
          <div className={styles.panelHead}><div><h4>Revenue by Date</h4><p>Expand a date to view its recorded transactions.</p></div></div>
          {data.dailyBreakdown.length ? <div className={styles.days}>{data.dailyBreakdown.map((day) => <details key={day.date} className={styles.day}>
            <summary><span>{new Date(day.date + "T00:00:00").toLocaleDateString("en-PH", { day: "numeric", month: "short", year: "numeric" })}</span><strong>{peso(day.totalSales)}</strong></summary>
            <div className={styles.categories}><span>Products {peso(day.productSales)}</span><span>Builds {peso(day.customBuildSales)}</span><span>Labor {peso(day.laborRevenue)}</span><span>Events {peso(day.ticketSales)}</span></div>
            <div className={styles.transactions}>{day.transactions.map((transaction, index) => <div key={day.date + transaction.name + index}>
              <span><b>{transaction.name}</b><small>{transaction.type} · Qty {transaction.quantity}</small></span><strong>{peso(transaction.amount)}</strong>
            </div>)}</div>
          </details>)}</div> : <p className={styles.message}>No recorded revenue in this date range.</p>}
        </div>
      </div>
    </> : null}
  </section>;
}
