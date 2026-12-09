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

type StatIconName = "processing" | "inventory" | "sales" | "events" | "messages";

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
  let upcomingEvents: { id: string; title: string; event_date: string; location: string }[] = [];

  if (admin) {
    const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const dateValue = Object.fromEntries(dateParts.map((part) => [part.type, part.value]));
    const dayStart = new Date(dateValue.year + "-" + dateValue.month + "-" + dateValue.day + "T00:00:00+08:00").toISOString();
    const dayEnd = new Date(new Date(dayStart).getTime() + 86400000).toISOString();
    const [newOrderResult, inProgressResult, eventsResult, signupsResult, messagesResult, paymentsResult, returnsResult, checkinsResult] = await Promise.all([
      admin.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
      admin.from("orders").select("id", { count: "exact", head: true }).eq("status", "shipping"),
      admin.from("events").select("id,title,event_date,location", { count: "exact" }).eq("status", "published").gte("event_date", now.toISOString()).order("event_date", { ascending: true }).limit(4),
      admin.from("event_registrations").select("id", { count: "exact", head: true }).eq("status", "registered").eq("payment_status", "pending"),
      admin.rpc("lnr_chat_inbox", {
        p_user: user.id,
        p_query: "",
        p_summary: true,
        p_before_time: null,
        p_before_id: null,
      }),
      admin.from("gcash_payments").select("id", { count: "exact", head: true }).eq("status", "pending"),
      admin.from("return_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "received"]),
      admin.from("event_registrations").select("id", { count: "exact", head: true }).eq("attendance_status", "completed").gte("completed_at", dayStart).lt("completed_at", dayEnd),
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
    upcomingEvents = (eventsResult.data ?? []) as typeof upcomingEvents;
  }

  const cards = [
    { label: "New Orders", value: newOrders, foot: "Orders awaiting action", href: "/admin/orders?tab=pending", icon: "processing" as const },
    { label: "In Progress", value: inProgressOrders, foot: "Orders being fulfilled", href: "/admin/orders?tab=shipping", icon: "inventory" as const },
    { label: "Upcoming Events", value: upcomingEventCount, foot: "Published events ahead", href: "/admin/events", icon: "events" as const },
    { label: "Pending Signups", value: pendingSignups, foot: "Registrations awaiting review", href: "/admin/events?tab=signups", icon: "events" as const },
    { label: "Unread Messages", value: unreadMessages, foot: "Customer messages awaiting reply", href: "/admin/messages", icon: "messages" as const },
    { label: "Payment Verification", value: pendingPayments, foot: "GCash submissions to review", href: "/admin/orders?tab=pending", icon: "processing" as const },
    { label: "Returns / Refunds", value: pendingReturns, foot: "Requests needing attention", href: "/admin/orders?tab=returns", icon: "processing" as const },
    { label: "Today's Check-ins", value: todaysCheckins, foot: "Event tickets completed today", href: "/admin/events", icon: "events" as const },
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
            Your operational overview of orders, event registrations, and customer messages.
          </p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.dateBadge}>{todayLabel}</span>
          <span className={styles.liveBadge}>
            <span className={styles.liveDot} />
            Live overview
          </span>
        </div>
      </header>

      <section className={styles.overviewSection} aria-label="Store operations overview">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 className={styles.sectionHeading}>At a glance</h2>
            <p className={styles.sectionDescription}>
              The items that need attention across your accessible work areas.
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

      <section className={styles.operationsSection} aria-label="Staff work areas">
        <div className={styles.sectionHeadingRow}>
          <div>
            <p className={styles.eyebrow}>YOUR WORK AREAS</p>
            <h2 className={styles.sectionHeading}>Operational activity</h2>
            <p className={styles.sectionDescription}>
              Open the shared Orders, Events, Messages, and Inventory workspaces.
            </p>
          </div>
        </div>
        <div className={styles.operationsGrid}>
          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>ORDER MANAGEMENT</span>
                <h3 className={styles.panelTitle}>Order queue</h3>
                <p className={styles.panelMeta}>Review orders and continue fulfillment.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="processing" /></span>
            </div>
            <ul className={styles.attentionList}>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}><strong>New orders</strong><small>Orders awaiting processing</small></span>
                <Link href="/admin/orders?tab=pending" className={styles.attentionCount}>{newOrders ?? "—"} <span>orders</span></Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}><strong>In progress</strong><small>Orders currently being fulfilled</small></span>
                <Link href="/admin/orders?tab=shipping" className={styles.attentionCount}>{inProgressOrders ?? "—"} <span>orders</span></Link>
              </li>
            </ul>
            <Link href="/admin/orders" className={styles.manageButton}>Open Orders <span aria-hidden="true">→</span></Link>
          </article>

          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>EVENT MANAGEMENT</span>
                <h3 className={styles.panelTitle}>Events and signups</h3>
                <p className={styles.panelMeta}>View event details, registrations, payments, and check-ins.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="events" /></span>
            </div>
            <ul className={styles.attentionList}>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}><strong>Upcoming events</strong><small>Published events scheduled ahead</small></span>
                <Link href="/admin/events" className={styles.attentionCount}>{upcomingEventCount ?? "—"} <span>events</span></Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}><strong>Pending signups</strong><small>Registrations awaiting payment review</small></span>
                <Link href="/admin/events?tab=signups" className={styles.attentionCount}>{pendingSignups ?? "—"} <span>riders</span></Link>
              </li>
            </ul>
            <Link href="/admin/events" className={styles.manageButton}>Open Events <span aria-hidden="true">→</span></Link>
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
        <div className={styles.operationsGrid}>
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
          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>CUSTOMER SUPPORT</span>
                <h3 className={styles.panelTitle}>Messages</h3>
                <p className={styles.panelMeta}>Read customer conversations, reply, and participate in Event Q&amp;A.</p>
              </div>
              <span className={styles.headerIcon}><StatIcon name="messages" /></span>
            </div>
            <p className={styles.panelMeta}>Unread messages: <strong>{unreadMessages ?? "—"}</strong></p>
            <Link href="/admin/messages" className={styles.manageButton}>Open Messages <span aria-hidden="true">→</span></Link>
          </article>
        </div>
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
  const inventoryAlertCount = businessInsights.error
    ? null
    : businessInsights.inventory.warningStock + businessInsights.inventory.lowStock + businessInsights.inventory.outOfStock;
  const todayLabel = new Date().toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    timeZone: "Asia/Manila",
    day: "numeric",
    year: "numeric",
  });

  const adminClient = getAdminClient();
  const [returnRequestsResult, cancelledOrderRefunds, cancelledSignupRefunds] = adminClient
    ? await Promise.all([
        adminClient.from("return_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "received"]),
        adminClient.from("orders").select("id", { count: "exact", head: true }).eq("status", "cancelled").eq("payment_method", "gcash").eq("payment_status", "paid"),
        adminClient.from("event_registrations").select("id", { count: "exact", head: true }).eq("status", "cancelled").eq("payment_method", "gcash").eq("payment_status", "paid"),
      ])
    : [null, null, null];
  const refundCounts = [returnRequestsResult, cancelledOrderRefunds, cancelledSignupRefunds].filter((result) => result && !result.error);
  const refundsCount = refundCounts.length
    ? String(refundCounts.reduce((sum, result) => sum + (result?.count ?? 0), 0))
    : "—";

  const statsCards = stats
    ? [
        {
          label: "New Sign Ups",
          value: String(stats.pendingSignups),
          icon: "events" as const,
          href: "/admin/events?tab=signups",
          foot: "Event registrations awaiting review",
        },
        {
          label: "Stock Alerts",
          value: businessInsights.error
            ? "—"
            : String(businessInsights.inventory.warningStock + businessInsights.inventory.lowStock + businessInsights.inventory.outOfStock),
          icon: "inventory" as const,
          href: "/admin/products",
          foot: "Warning, low, or unavailable products",
        },
        {
          label: "Today's Sales",
          value: formatPeso(stats.todaySales),
          icon: "sales" as const,
          href: null,
          foot: "Recorded sales today",
        },
        {
          label: "Returns / Refunds",
          value: refundsCount,
          icon: "processing" as const,
          href: "/admin/orders?tab=returns",
          foot: "Requests requiring attention",
        },
      ]
    : [];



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
          <span className={styles.liveBadge}>
            <span className={styles.liveDot} />
            Live overview
          </span>
        </div>
      </header>

      <section className={styles.overviewSection} aria-label="Business overview" id="dashboard-overview">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 className={styles.sectionHeading}>At a glance</h2>
            <p className={styles.sectionDescription}>
              Key numbers that help you keep the shop moving.
            </p>
          </div>
          <Link href="/admin/orders" className={styles.textLink}>
            View all orders <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className={styles.stats}>
          {statsCards.length > 0 ? (
            <>
              <NewOrdersStatCard initialCount={stats?.newOrders ?? 0} />
              {statsCards.map((stat) => {
                const cardClass = stat.icon === "sales" ? styles.salesCard : `${styles.card} ${stat.icon === "inventory" ? styles.inventoryCard : styles.processingCard}`;
                const content = (
                  <>
                    <div className={styles.cardTop}>
                      <p className={styles.cardLabel}>{stat.label}</p>
                      <span className={styles.cardIcon}>
                        <StatIcon name={stat.icon} />
                      </span>
                    </div>
                    <p className={styles.cardValue}>{stat.value}</p>
                    <span className={styles.cardFoot}>{stat.foot}</span>
                  </>
                );
                return stat.href
                  ? <Link key={stat.label} href={stat.href} className={cardClass}>{content}</Link>
                  : <article key={stat.label} className={cardClass}>{content}</article>;
              })}
            </>
          ) : (
            <article className={styles.errorCard}>
              <strong>Dashboard metrics unavailable</strong>
              <span>{statsResult.error ?? "Please refresh the page."}</span>
            </article>
          )}
        </div>
      </section>

      <DashboardSectionNavigation />

      <section className={styles.operationsSection} aria-label="Priority actions" id="dashboard-priority-actions">
        <div className={styles.sectionHeadingRow}>
          <div>
            <p className={styles.eyebrow}>ADMIN PRIORITIES</p>
            <h2 className={styles.sectionHeading}>Priority actions</h2>
            <p className={styles.sectionDescription}>
              Resolve pending payments, stock issues, and customer questions before reviewing performance.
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
                  Outstanding items that may need admin action.
                </p>
              </div>
              <span className={styles.headerIcon} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3 2.8 19h18.4L12 3Z" />
                  <path d="M12 9v4m0 3h.01" />
                </svg>
              </span>
            </div>

            <ul className={styles.attentionList}>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}>
                  <strong>Event payments</strong>
                  <small>Registrations awaiting payment review</small>
                </span>
                <Link href="/admin/registrations" className={`${styles.attentionCount} ${(stats?.pendingSignups ?? 0) > 0 ? styles.attentionWarning : styles.attentionClear}`}>
                  {stats?.pendingSignups ?? 0} <span>riders</span>
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}>
                  <strong>Inventory alerts</strong>
                  <small>{businessInsights.error ? "Stock status is currently unavailable" : `${businessInsights.inventory.outOfStock} out of stock · ${businessInsights.inventory.lowStock} low · ${businessInsights.inventory.warningStock} warning`}</small>
                </span>
                <Link href="/admin/products" className={`${styles.attentionCount} ${inventoryAlertCount === null ? styles.attentionNeutral : inventoryAlertCount > 0 ? styles.attentionWarning : styles.attentionClear}`}>
                  {inventoryAlertCount === null ? "—" : inventoryAlertCount} <span>products</span>
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}>
                  <strong>Event questions</strong>
                  <small>Customer questions awaiting an LNR reply</small>
                </span>
                <Link href="/admin/messages?view=event-qa" className={`${styles.attentionCount} ${(businessInsights.pendingEventQuestions ?? 0) > 0 ? styles.attentionWarning : styles.attentionClear}`}>
                  {businessInsights.pendingEventQuestions ?? "—"} <span>{businessInsights.pendingEventQuestions === 1 ? "question" : "questions"}</span>
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}>
                  <strong>Draft events</strong>
                  <small>Events not yet published to customers</small>
                </span>
                <Link href="/admin/events" className={`${styles.attentionCount} ${styles.attentionNeutral}`}>
                  {stats?.draftEvents ?? 0} <span>events</span>
                </Link>
              </li>
            </ul>
          </article>

          <UpcomingEventCapacity data={businessInsights} />
        </div>
      </section>

      <BusinessInsights data={businessInsights} />

      <div id="dashboard-revenue-analytics" className={styles.anchorTarget}>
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
      </div>

      <div id="dashboard-recommended-decisions" className={styles.anchorTarget}>
        <BusinessRecommendations data={businessInsights} />
      </div>
    </section>
  );
}
