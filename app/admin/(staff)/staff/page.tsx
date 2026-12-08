import type { Metadata } from "next";
import { getAdminClient } from "@/lib/supabase/admin";
import StaffCheckInForm from "@/components/admin/StaffCheckInForm";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff Workspace | LNR Cycle Center" };

type StaffOrder = {
  id: string;
  order_number: string;
  customer_name: string;
  status: string;
  created_at: string;
  order_items?: { product_name: string; quantity: number }[] | null;
};

type LowStockProduct = { id: string; name: string; sku: string | null; stock: number };

function orderStatus(status: string) {
  if (status === "pending") return "New order";
  if (status === "shipping") return "In progress";
  return status.replaceAll("_", " ");
}

function stockState(stock: number) {
  if (stock <= 0) return { label: "Out of stock", className: styles.stockOut };
  if (stock <= 4) return { label: "Low stock", className: styles.stockLow };
  return { label: "Restock soon", className: styles.stockWarning };
}

export default async function StaffWorkspacePage() {
  const admin = getAdminClient();
  let orders: StaffOrder[] = [];
  let lowStockProducts: LowStockProduct[] = [];
  let openOrdersCount: number | null = null;
  let stockAlertsCount: number | null = null;
  let ordersError: string | null = null;
  let stockError: string | null = null;

  if (!admin) {
    ordersError = "The store operations service is unavailable.";
    stockError = "The inventory service is unavailable.";
  } else {
    const [ordersResult, stockResult] = await Promise.all([
      admin
        .from("orders")
        .select("id,order_number,customer_name,status,created_at,order_items(product_name,quantity)", { count: "exact" })
        .in("status", ["pending", "shipping"])
        .order("created_at", { ascending: false })
        .limit(8),
      admin
        .from("products")
        .select("id,name,sku,stock", { count: "exact" })
        .eq("status", "active")
        .lte("stock", 9)
        .order("stock", { ascending: true })
        .limit(8),
    ]);

    orders = (ordersResult.data ?? []) as StaffOrder[];
    lowStockProducts = (stockResult.data ?? []) as LowStockProduct[];
    openOrdersCount = ordersResult.count ?? null;
    stockAlertsCount = stockResult.count ?? null;
    ordersError = ordersResult.error ? "The order queue could not be loaded." : null;
    stockError = stockResult.error ? "Stock alerts could not be loaded." : null;
  }

  return (
    <section className={styles.page}>
      <header className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>STORE OPERATIONS</p>
          <h1>Staff Workspace</h1>
          <p>Order queue, stock awareness, and event entry check-in.</p>
        </div>
        <span className={styles.staffBadge}>STORE STAFF ACCESS</span>
      </header>

      <div className={styles.metrics}>
        <article className={styles.metric}>
          <span>Open orders</span>
          <strong>{openOrdersCount === null ? "—" : openOrdersCount}</strong>
          <small>New and in-progress orders</small>
        </article>
        <article className={styles.metric}>
          <span>Stock alerts</span>
          <strong>{stockAlertsCount === null ? "—" : stockAlertsCount}</strong>
          <small>Active products with 9 or fewer units</small>
        </article>
        <article className={styles.metricAction}>
          <span>Event operations</span>
          <strong>Ticket check-in</strong>
          <small>Verify paid registrations and record attendance</small>
        </article>
      </div>

      <div className={styles.columns}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2>Order queue</h2><p>Basic fulfillment reference only. Payment and contact details are hidden.</p></div>
            <span className={styles.panelCount}>{openOrdersCount ?? "—"}</span>
          </div>
          {ordersError ? <p className={styles.error}>{ordersError}</p> : null}
          {!ordersError && orders.length === 0 ? <p className={styles.empty}>There are no open orders right now.</p> : null}
          {orders.length > 0 ? (
            <div className={styles.orderList}>
              {orders.map((order) => (
                <article className={styles.orderRow} key={order.id}>
                  <div className={styles.orderTop}>
                    <strong>#{order.order_number}</strong>
                    <span className={styles.orderStatus}>{orderStatus(order.status)}</span>
                  </div>
                  <p>{order.customer_name}</p>
                  <small>{(order.order_items ?? []).map((item) => `${item.product_name} × ${item.quantity}`).join(" · ") || "Order items not available"}</small>
                </article>
              ))}
            </div>
          ) : null}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div><h2>Stock alerts</h2><p>Products that may need replenishment.</p></div>
            <span className={styles.panelCount}>{stockAlertsCount ?? "—"}</span>
          </div>
          {stockError ? <p className={styles.error}>{stockError}</p> : null}
          {!stockError && lowStockProducts.length === 0 ? <p className={styles.empty}>No active products are currently below the stock alert threshold.</p> : null}
          {lowStockProducts.length > 0 ? (
            <div className={styles.stockList}>
              {lowStockProducts.map((product) => {
                const state = stockState(product.stock);
                return (
                  <article key={product.id} className={styles.stockRow}>
                    <div><strong>{product.name}</strong><small>{product.sku || "No SKU"}</small></div>
                    <div className={styles.stockRight}><b>{product.stock}</b><span className={state.className}>{state.label}</span></div>
                  </article>
                );
              })}
            </div>
          ) : null}
        </section>
      </div>

      <section className={styles.checkInPanel}>
        <div>
          <p className={styles.eyebrow}>EVENT DAY</p>
          <h2>Check in a rider</h2>
          <p>Scan the QR code on the participant’s e-ticket. You can also enter the registration code below.</p>
        </div>
        <StaffCheckInForm />
      </section>

      <p className={styles.accessNote}>
        Staff access is limited: this workspace does not show sales analytics, customer contact details, payment records, refunds, messages, product prices/costs, or store settings.
      </p>
    </section>
  );
}
