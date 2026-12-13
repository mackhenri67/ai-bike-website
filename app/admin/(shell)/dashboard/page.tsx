import type { Metadata } from "next";
import Link from "next/link";
import RevenueAnalytics from "@/components/admin/dashboard/RevenueAnalytics";
import DashboardSectionNavigation from "@/components/admin/dashboard/DashboardSectionNavigation";
import NewOrdersStatCard from "@/components/admin/dashboard/NewOrdersStatCard";
import BusinessInsights, { BusinessRecommendations, UpcomingEventCapacity } from "@/components/admin/dashboard/BusinessInsights";
import {
  getDashboardStats,
  getRevenueSeries,
  getRevenueComparisons,
} from "@/lib/data/admin/dashboard";
import { getBusinessInsights } from "@/lib/data/admin/business-insights";
import { formatPeso } from "@/components/customer/data";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";
import type { User } from "@supabase/supabase-js";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Dashboard | LnR Cycle Center",
};

export const dynamic = "force-dynamic";

type StatIconName = "processing" | "inventory" | "sales" | "events" | "messages" | "customers";

function StatIcon({ name }: { name: StatIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "processing" ? (
        <>
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M8 3v4M16 3v4M4 10h16" />
          <path d="m9 15 2 2 4-4" />
        </>
      ) : name === "inventory" ? (
        <>
          <path d="m12 3 9 4.5v9L12 21l-9-4.5v-9L12 3Z" />
          <path d="m3.5 7.7 8.5 4.4 8.5-4.4M12 12.1V21" />
        </>
      ) : name === "customers" ? (
        <>
          <path d="M16 20v-1.5a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4V20" />
          <circle cx="10" cy="7" r="4" />
          <path d="M20 20v-1.5a4 4 0 0 0-3-3.87M16 3.2a4 4 0 0 1 0 7.6" />
        </>
      ) : name === "events" ? (
        <>
          <rect x="3.5" y="5" width="17" height="16" rx="2" />
          <path d="M7.5 3v4M16.5 3v4M3.5 10h17M8 14h3M8 17h6" />
        </>
      ) : name === "messages" ? (
        <>
          <path d="M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2v-5.2A7.5 7.5 0 1 1 20.5 11.5Z" />
          <path d="M8 11h8M8 14h5" />
        </>
      ) : (
        <>
          <path d="M4 19V5M4 19h16" />
          <path d="m7 15 4-4 3 2 5-6" />
        </>
      )}
    </svg>
  );
}

async function StaffDashboard({ user }: { user: User }) {
  const admin = getAdminClient();
  const now = new Date();
  const todayLabel = now.toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  });

  let newOrders: number | null = null;
  let inProgressOrders: number | null = null;
  let upcomingEventCount: number | null = null;
  let pendingSignups: number | null = null;
  let unreadMessages: number | null = null;
  let pendingPayments: number | null = null;
  let pendingReturns: number | null = null;
  let todaysCheckins: number | null = null;
  let stockAlerts: number | null = null;
  let upcomingEvents: { id: string; title: string; event_date: string; location: string }[] = [];

  if (admin) {
    const dateParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const dateValue = Object.fromEntries(dateParts.map((part) => [part.type, part.value]));
    const dayStart = new Date(
      dateValue.year + "-" + dateValue.month + "-" + dateValue.day + "T00:00:00+08:00",
    ).toISOString();
    const dayEnd = new Date(new Date(dayStart).getTime() + 86400000).toISOString();

    const [
      newOrderResult,
      inProgressResult,
      eventsResult,
      signupsResult,
      messagesResult,
      paymentsResult,
      returnsResult,
      checkinsResult,
      stockResult,
    ] = await Promise.all([
      admin.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
      admin.from("orders").select("id", { count: "exact", head: true }).eq("status", "shipping"),
      admin.from("events").select("id,title,event_date,location", { count: "exact" })
        .eq("status", "published").gte("event_date", now.toISOString())
        .order("event_date", { ascending: true }).limit(4),
      admin.from("event_registrations").select("id", { count: "exact", head: true })
        .eq("status", "registered").eq("payment_status", "pending"),
      admin.rpc("lnr_chat_inbox", {
        p_user: user.id,
        p_query: "",
        p_summary: true,
        p_before_time: null,
        p_before_id: null,
      }),
      admin.from("gcash_payments").select("id", { count: "exact", head: true }).eq("status", "pending"),
      admin.from("return_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "received"]),
      admin.from("event_registrations").select("id", { count: "exact", head: true })
        .eq("attendance_status", "completed").gte("completed_at", dayStart).lt("completed_at", dayEnd),
      admin.from("products").select("id", { count: "exact", head: true })
        .lt("stock", 10).neq("status", "archived"),
    ]);

    newOrders = newOrderResult.error ? null : newOrderResult.count ?? 0;
    inProgressOrders = inProgressResult.error ? null : inProgressResult.count ?? 0;
    upcomingEventCount = eventsResult.error ? null : eventsResult.count ?? 0;
    pendingSignups = signupsResult.error ? null : signupsResult.count ?? 0;
    const messageSummary = messagesResult.data as { unread_count?: number } | null;
    unreadMessages = messagesResult.error || typeof messageSummary?.unread_count !== "number"
      ? null
      : messageSummary.unread_count;
    pendingPayments = paymentsResult.error ? null : paymentsResult.count ?? 0;
    pendingReturns = returnsResult.error ? null : returnsResult.count ?? 0;
    todaysCheckins = checkinsResult.error ? null : checkinsResult.count ?? 0;
    stockAlerts = stockResult.error ? null : stockResult.count ?? 0;
    upcomingEvents = eventsResult.error ? [] : (eventsResult.data ?? []) as typeof upcomingEvents;
  }

  const cards = [
    { label: "New Orders", value: newOrders, foot: "Orders awaiting action", href: "/admin/orders?tab=pending", icon: "processing" as const },
    { label: "In Progress", value: inProgressOrders, foot: "Orders being fulfilled", href: "/admin/orders?tab=shipping", icon: "inventory" as const },
    { label: "Pending Event Payments", value: pendingSignups, foot: "Registrations awaiting payment review", href: "/admin/events?tab=signups", icon: "events" as const },
    { label: "Unread Messages", value: unreadMessages, foot: "Customer messages awaiting reply", href: "/admin/messages", icon: "messages" as const },
    { label: "Stock Alerts", value: stockAlerts, foot: "Products with fewer than 10 in stock", href: "/admin/products", icon: "inventory" as const },
  ];

  const priorityTasks = [
    { label: "GCash verification", detail: "Customer payment submissions waiting for review", count: pendingPayments, unit: "payments", href: "/admin/orders?tab=pending" },
    { label: "Returns / refunds", detail: "Requests or transfers requiring attention", count: pendingReturns, unit: "requests", href: "/admin/orders?tab=returns" },
    { label: "Event check-ins", detail: "Tickets checked in today", count: todaysCheckins, unit: "check-ins", href: "/admin/events" },
    { label: "Upcoming events", detail: "Published community events still ahead", count: upcomingEventCount, unit: "events", href: "/admin/events" },
  ];

  const formatEventDate = (value: string) =>
    new Date(value).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Manila",
    });

  return (
    <section className={styles.page} id="dashboard-top">
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>STORE OPERATIONS</p>
          <h1 className={styles.title}>Dashboard</h1>
          <p className={styles.pageDescription}>
            Your operational overview of orders, product availability, event registrations, and customer messages.
          </p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.dateBadge}>{todayLabel}</span>
          <span className={styles.liveBadge}>Dashboard snapshot</span>
        </div>
      </header>

      <section className={styles.overviewSection} aria-label="Store operations overview">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 className={styles.sectionHeading}>At a glance</h2>
            <p className={styles.sectionDescription}>
              The key numbers for the work areas available to your staff account.
            </p>
            <p className={styles.overviewFootnote}>
              Most figures refresh when the dashboard is reloaded. New Orders updates automatically.
            </p>
          </div>
        </div>
        <div className={`${styles.stats} ${styles.staffStats}`}>
          {cards.map((card) => (
            <Link key={card.label} href={card.href} className={`${styles.card} ${card.icon === "inventory" ? styles.inventoryCard : styles.processingCard}`}>
              <div className={styles.cardTop}>
                <p className={styles.cardLabel}>{card.label}</p>
                <span className={styles.cardIcon}><StatIcon name={card.icon} /></span>
              </div>
              <p className={styles.cardValue}>{card.value === null ? "—" : card.value}</p>
              <span className={styles.cardFoot}>{card.foot}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className={styles.operationsSection} aria-label="Staff priority actions">
        <div className={styles.sectionHeadingRow}>
          <div>
            <p className={styles.eyebrow}>YOUR PRIORITIES</p>
            <h2 className={styles.sectionHeading}>Priority actions</h2>
            <p className={styles.sectionDescription}>
              Quick access to payment reviews, customer requests, and event activity.
            </p>
          </div>
        </div>
        <article className={styles.operationCard}>
          <div className={styles.priorityTasks}>
            {priorityTasks.map((task) => {
              const stateClass = task.count === null
                ? styles.attentionNeutral
                : task.count > 0
                  ? styles.attentionWarning
                  : styles.attentionClear;
              const stateLabel = task.count === null
                ? "unavailable"
                : task.count === 0
                  ? "clear"
                  : task.unit;
              return (
                <Link href={task.href} key={task.label} className={styles.priorityTask}>
                  <span className={styles.priorityTaskCopy}>
                    <strong>{task.label}</strong>
                    <small>{task.detail}</small>
                  </span>
                  <span className={`${styles.attentionCount} ${stateClass}`}>
                    {task.count === null ? "—" : task.count}
                    <span>{stateLabel}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </article>
      </section>

      <section className={styles.operationsSection} aria-label="Staff workspaces">
        <div className={styles.sectionHeadingRow}>
          <div>
            <p className={styles.eyebrow}>YOUR WORK AREAS</p>
            <h2 className={styles.sectionHeading}>Workspaces</h2>
            <p className={styles.sectionDescription}>
              Open the workspaces available to your staff account. Product information is view-only.
            </p>
          </div>
        </div>
        <div className={styles.operationsGrid}>
          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>ORDER MANAGEMENT</span>
                <h3 className={styles.panelTitle}>Order queue</h3>
                <p className={styles.panelMeta}>Review customer orders and continue fulfillment.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="processing" /></span>
            </div>
            <Link href="/admin/orders" className={styles.manageButton}>Open Orders <span aria-hidden="true">→</span></Link>
          </article>

          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>PRODUCT INFORMATION</span>
                <h3 className={styles.panelTitle}>Product catalogue</h3>
                <p className={styles.panelMeta}>Look up product details, prices, variations, and available stock. View-only access.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="inventory" /></span>
            </div>
            <Link href="/admin/products" className={styles.manageButton}>Open Products <span aria-hidden="true">→</span></Link>
          </article>

          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>EVENT MANAGEMENT</span>
                <h3 className={styles.panelTitle}>Events and signups</h3>
                <p className={styles.panelMeta}>View event details, registrations, payments, and ticket check-ins.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="events" /></span>
            </div>
            <Link href="/admin/events" className={styles.manageButton}>Open Events <span aria-hidden="true">→</span></Link>
          </article>

          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>CUSTOMER SUPPORT</span>
                <h3 className={styles.panelTitle}>Messages</h3>
                <p className={styles.panelMeta}>Read and reply to customer conversations and Event Q&amp;A.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="messages" /></span>
            </div>
            <Link href="/admin/messages" className={styles.manageButton}>Open Messages <span aria-hidden="true">→</span></Link>
          </article>
        </div>
      </section>

      <section className={styles.operationsSection} aria-label="Upcoming events">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 className={styles.sectionHeading}>Upcoming events</h2>
            <p className={styles.sectionDescription}>The next published events on the store calendar.</p>
          </div>
          <Link href="/admin/events" className={styles.textLink}>View all events <span aria-hidden="true">→</span></Link>
        </div>
        <article className={styles.operationCard}>
          {upcomingEvents.length ? (
            <ul className={styles.attentionList}>
              {upcomingEvents.map((event) => (
                <li key={event.id} className={styles.attentionItem}>
                  <span className={styles.attentionCopy}>
                    <strong>{event.title}</strong>
                    <small>{event.location} · {formatEventDate(event.event_date)}</small>
                  </span>
                  <Link href="/admin/events" className={styles.manageButton}>View</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.emptyEvent}>{admin ? "No upcoming published events." : "The store service is unavailable."}</p>
          )}
        </article>
      </section>
    </section>
  );
}
export default async function AdminDashboardPage() {
  const user = await requireAdminOrStaff();
  if (isStaff(user)) return <StaffDashboard user={user} />;
  const [
    statsResult,
    dailyRevenue,
    weeklyRevenue,
    monthlyRevenue,
    businessInsights,
    revenueComparisons,
  ] = await Promise.all([
    getDashboardStats(),
    getRevenueSeries("daily"),
    getRevenueSeries("weekly"),
    getRevenueSeries("monthly"),
    getBusinessInsights(),
    getRevenueComparisons(),
  ]);

  const stats = statsResult.data;
  const todayLabel = new Date().toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    timeZone: "Asia/Manila",
    day: "numeric",
    year: "numeric",
  });

  const adminClient = getAdminClient();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [
    returnRequestsResult,
    cancelledOrderRefunds,
    cancelledSignupRefunds,
    pendingPaymentResult,
    lifetimeOrdersResult,
    lifetimeTicketsResult,
    newSignupsResult,
  ] = adminClient
    ? await Promise.all([
        adminClient.from("return_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "received"]),
        adminClient.from("orders").select("id", { count: "exact", head: true }).eq("status", "cancelled").eq("payment_method", "gcash").eq("payment_status", "paid"),
        adminClient.from("event_registrations").select("id", { count: "exact", head: true }).eq("status", "cancelled").eq("payment_method", "gcash").eq("payment_status", "paid"),
        adminClient.from("gcash_payments").select("id", { count: "exact", head: true }).eq("status", "pending"),
        adminClient.from("orders").select("subtotal,discount,labor_cost").not("status", "eq", "cancelled"),
        adminClient.from("event_registrations").select("amount_paid").eq("payment_status", "paid").eq("status", "registered"),
        adminClient.from("customers").select("id", { count: "exact", head: true }).not("auth_user_id", "is", null).gte("created_at", thirtyDaysAgo),
      ])
    : [null, null, null, null, null, null, null];

  const refundQueryResults = [returnRequestsResult, cancelledOrderRefunds, cancelledSignupRefunds];
  const refundsCount = refundQueryResults.every((result) => result && !result.error)
    ? refundQueryResults.reduce((sum, result) => sum + (result?.count ?? 0), 0)
    : null;
  const pendingPaymentCount = pendingPaymentResult && !pendingPaymentResult.error
    ? pendingPaymentResult.count ?? 0
    : null;
  const newSignupsCount = newSignupsResult && !newSignupsResult.error
    ? newSignupsResult.count ?? 0
    : null;
  const stockAlertsCount = businessInsights.error
    ? null
    : businessInsights.inventory.warningStock + businessInsights.inventory.lowStock + businessInsights.inventory.outOfStock;
  const lifetimeSalesCount = lifetimeOrdersResult && !lifetimeOrdersResult.error && lifetimeTicketsResult && !lifetimeTicketsResult.error
    ? ((lifetimeOrdersResult.data ?? []) as { subtotal: number; discount: number | null; labor_cost: number | null }[])
        .reduce((sum, order) => sum + Math.max(0, Number(order.subtotal ?? 0) - Number(order.discount ?? 0)) + Number(order.labor_cost ?? 0), 0)
      + ((lifetimeTicketsResult.data ?? []) as { amount_paid: number }[])
        .reduce((sum, registration) => sum + Number(registration.amount_paid ?? 0), 0)
    : null;

  const overviewCards = [
    {
      label: "Total Sales",
      value: lifetimeSalesCount === null ? "—" : formatPeso(lifetimeSalesCount),
      icon: "sales" as const,
      href: "/admin/dashboard#dashboard-revenue-analytics",
      foot: "All recorded orders, labor, and paid tickets",
      toneClass: styles.salesCard,
    },
    {
      label: "New Sign Ups",
      value: newSignupsCount === null ? "—" : String(newSignupsCount),
      icon: "customers" as const,
      href: "/admin/customers",
      foot: "Customer accounts created in the last 30 days",
      toneClass: "",
    },
    {
      label: "Returns / Refunds",
      value: refundsCount === null ? "—" : String(refundsCount),
      icon: "processing" as const,
      href: "/admin/orders?tab=returns",
      foot: "Requests and GCash refunds needing attention",
      cardClass: styles.card,
    },
    {
      label: "Products / Low Stock",
      value: stockAlertsCount === null ? "—" : String(stockAlertsCount),
      icon: "inventory" as const,
      href: "/admin/products",
      foot: "Warning, low, or out-of-stock products",
      toneClass: styles.inventoryCard,
    },
  ];

  const priorityTasks = [
    { label: "New orders", detail: "Orders awaiting admin action", count: stats?.newOrders ?? null, unit: "orders", href: "/admin/orders?tab=pending" },
    { label: "GCash verification", detail: "Payment submissions waiting for review", count: pendingPaymentCount, unit: "payments", href: "/admin/orders?tab=pending" },
    { label: "Returns / refunds", detail: "Customer requests or transfers needing attention", count: refundsCount, unit: "requests", href: "/admin/orders?tab=returns" },
    { label: "Event payment review", detail: "Registrations awaiting payment verification", count: stats?.pendingSignups ?? null, unit: "sign-ups", href: "/admin/events?tab=signups" },
    { label: "Event questions", detail: "Customer questions without an admin reply", count: businessInsights.error ? null : businessInsights.pendingEventQuestions, unit: "questions", href: "/admin/messages?view=event-qa" },
    { label: "Stock alerts", detail: "Warning, low, or out-of-stock products", count: stockAlertsCount, unit: "products", href: "/admin/products" },
    { label: "Draft events", detail: "Events not yet published to customers", count: stats?.draftEvents ?? null, unit: "events", href: "/admin/events" },
  ];



  return (
    <section className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>STORE OPERATIONS</p>
          <h1 className={styles.title}>Dashboard</h1>
          <p className={styles.pageDescription}>
            Your store at a glance. Track sales, orders, inventory, and cycling events.
          </p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.dateBadge}>{todayLabel}</span>
          <span className={styles.liveBadge}>Dashboard snapshot</span>
        </div>
      </header>

      <section className={styles.overviewSection} aria-label="Business overview">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 className={styles.sectionHeading}>At a glance</h2>
            <p className={styles.sectionDescription}>
              The five numbers most useful for checking the store at a glance.
            </p>
            <p className={styles.overviewFootnote}>
              Most figures refresh when this page reloads. The New Orders count updates automatically.
            </p>
          </div>
          <Link href="/admin/orders" className={styles.textLink}>
            View all orders <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className={styles.stats}>
          <NewOrdersStatCard initialCount={stats?.newOrders ?? 0} />
          {overviewCards.map((card) => (
            <Link key={card.label} href={card.href} className={`${styles.card} ${card.toneClass}`}>
              <div className={styles.cardTop}>
                <p className={styles.cardLabel}>{card.label}</p>
                <span className={styles.cardIcon}>
                  <StatIcon name={card.icon} />
                </span>
              </div>
              <p className={styles.cardValue}>{card.value}</p>
              <span className={styles.cardFoot}>{card.foot}</span>
            </Link>
          ))}
        </div>
      </section>

      <DashboardSectionNavigation
        sections={[
          {
            id: "dashboard-priority-actions",
            label: "Priority Actions",
            content: (
              <section className={styles.operationsSection} aria-label="Priority actions">
                <div className={styles.sectionHeadingRow}>
                  <div>
                    <p className={styles.eyebrow}>ADMIN PRIORITIES</p>
                    <h2 className={styles.sectionHeading}>Priority actions</h2>
                    <p className={styles.sectionDescription}>
                      Review orders, payment checks, refunds, customer questions, inventory alerts, and unpublished events.
                    </p>
                  </div>
                </div>
                <div className={styles.operationsGrid}>
                  <article className={`${styles.operationCard} ${styles.priorityCard}`}>
                    <div className={styles.operationHeader}>
                      <div>
                        <span className={styles.panelEyebrow}>PRIORITY CHECK</span>
                        <h3 className={styles.panelTitle}>Needs attention</h3>
                        <p className={styles.panelMeta}>
                          Open items are highlighted; cleared items remain visible for a quick status check.
                        </p>
                      </div>
                      <span className={styles.headerIcon} aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 3 2.8 19h18.4L12 3Z" />
                          <path d="M12 9v4m0 3h.01" />
                        </svg>
                      </span>
                    </div>
                    <div className={styles.priorityTasks}>
                      {priorityTasks.map((task) => {
                        const stateClass = task.count === null
                          ? styles.attentionNeutral
                          : task.count > 0
                            ? styles.attentionWarning
                            : styles.attentionClear;
                        const stateLabel = task.count === null
                          ? "unavailable"
                          : task.count === 0
                            ? "clear"
                            : task.unit;
                        return (
                          <Link href={task.href} key={task.label} className={styles.priorityTask}>
                            <span className={styles.priorityTaskCopy}>
                              <strong>{task.label}</strong>
                              <small>{task.detail}</small>
                            </span>
                            <span className={`${styles.attentionCount} ${stateClass}`}>
                              {task.count === null ? "—" : task.count}
                              <span>{stateLabel}</span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </article>
                  <UpcomingEventCapacity data={businessInsights} />
                </div>
              </section>
            ),
          },
          {
            id: "dashboard-insights-performance",
            label: "Insights & Performance",
            content: <BusinessInsights data={businessInsights} />,
          },
          {
            id: "dashboard-revenue-analytics",
            label: "Revenue Analytics",
            content: (
              <RevenueAnalytics
                dailyData={dailyRevenue.data ?? []}
                weeklyData={weeklyRevenue.data ?? []}
                monthlyData={monthlyRevenue.data ?? []}
                error={
                  dailyRevenue.error ??
                  weeklyRevenue.error ??
                  monthlyRevenue.error ??
                  undefined
                }
                comparison={revenueComparisons.data}
                comparisonError={revenueComparisons.error}
              />
            ),
          },
          {
            id: "dashboard-recommended-decisions",
            label: "Recommended Actions",
            content: <BusinessRecommendations data={businessInsights} />,
          },
        ]}
      />
    </section>
  );
}
