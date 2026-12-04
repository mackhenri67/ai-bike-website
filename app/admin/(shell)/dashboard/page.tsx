import type { Metadata } from "next";
import Link from "next/link";
import RevenueAnalytics from "@/components/admin/dashboard/RevenueAnalytics";
import NewOrdersStatCard from "@/components/admin/dashboard/NewOrdersStatCard";
import BusinessInsights, { BusinessRecommendations } from "@/components/admin/dashboard/BusinessInsights";
import {
  getDashboardStats,
  getRevenueSeries,
  getRevenueComparisons,
} from "@/lib/data/admin/dashboard";
import { getBusinessInsights } from "@/lib/data/admin/business-insights";
import { formatPeso } from "@/components/customer/data";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Dashboard | LnR Cycle Center",
};

export const dynamic = "force-dynamic";

function formatEventDateLong(value: string): string {
  return new Date(value).toLocaleDateString("en-PH", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatEventTime(value: string): string {
  return new Date(value).toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

type StatIconName = "processing" | "inventory" | "sales";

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
      ) : (
        <>
          <path d="M4 19V5M4 19h16" />
          <path d="m7 15 4-4 3 2 5-6" />
        </>
      )}
    </svg>
  );
}

export default async function AdminDashboardPage() {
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

  const statsCards = stats
    ? [
        {
          label: "Processing Orders",
          value: String(stats.processingOrders),
          icon: "processing" as const,
        },
        {
          label: "Low-Stock Products",
          value: businessInsights.error
            ? "—"
            : String(businessInsights.inventory.lowStock),
          icon: "inventory" as const,
        },
        {
          label: "Today's Sales",
          value: formatPeso(stats.todaySales),
          icon: "sales" as const,
        },
      ]
    : [];

  const next = stats?.nextEvent ?? null;
  const nextBooked = next?.slotsBooked ?? 0;
  const nextCapacity = next?.capacity ?? 0;
  const nextFilled =
    nextCapacity > 0
      ? Math.min(100, Math.round((nextBooked / nextCapacity) * 100))
      : 0;
  const nextLeft = Math.max(0, nextCapacity - nextBooked);
  const outOfStock = businessInsights.error
    ? null
    : businessInsights.inventory.outOfStock;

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

      <section className={styles.overviewSection} aria-label="Business overview">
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
              {statsCards.map((stat) => (
                <article
                  key={stat.label}
                  className={stat.icon === "sales" ? styles.salesCard : styles.card}
                >
                  <div className={styles.cardTop}>
                    <p className={styles.cardLabel}>{stat.label}</p>
                    <span className={styles.cardIcon}>
                      <StatIcon name={stat.icon} />
                    </span>
                  </div>
                  <p className={styles.cardValue}>{stat.value}</p>
                  <span className={styles.cardFoot}>
                    {stat.icon === "processing"
                      ? "Orders being prepared"
                      : stat.icon === "inventory"
                        ? "Products below stock threshold"
                        : "Recorded sales today"}
                  </span>
                </article>
              ))}
            </>
          ) : (
            <article className={styles.errorCard}>
              <strong>Dashboard metrics unavailable</strong>
              <span>{statsResult.error ?? "Please refresh the page."}</span>
            </article>
          )}
        </div>
      </section>

      <section className={styles.operationsSection} aria-label="Operational overview">
        <div className={styles.sectionHeadingRow}>
          <div>
            <p className={styles.eyebrow}>KEEP THINGS MOVING</p>
            <h2 className={styles.sectionHeading}>Operations</h2>
            <p className={styles.sectionDescription}>
              Current operational follow-ups and the next scheduled event.
            </p>
          </div>
        </div>

        <div className={styles.operationsGrid}>
          <article className={styles.operationCard}>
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
                <Link href="/admin/registrations" className={styles.attentionCount}>
                  {stats?.pendingSignups ?? 0} <span>riders</span>
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}>
                  <strong>Out-of-stock products</strong>
                  <small>Items that are currently unavailable</small>
                </span>
                <Link href="/admin/products" className={styles.attentionCount}>
                  {outOfStock === null ? "—" : outOfStock} <span>items</span>
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionCopy}>
                  <strong>Draft events</strong>
                  <small>Events not yet published to customers</small>
                </span>
                <Link href="/admin/events" className={styles.attentionCount}>
                  {stats?.draftEvents ?? 0} <span>events</span>
                </Link>
              </li>
            </ul>
          </article>

          <article className={styles.operationCard}>
            <div className={styles.operationHeader}>
              <div>
                <span className={styles.panelEyebrow}>UP NEXT</span>
                <h3 className={styles.panelTitle}>
                  {next ? next.title : "No upcoming events"}
                </h3>
                <p className={styles.panelMeta}>
                  {next
                    ? formatEventDateLong(next.eventDate) + " · " + formatEventTime(next.eventDate)
                    : "Publish an event to start taking sign ups."}
                </p>
              </div>
              <Link href="/admin/events" className={styles.manageButton}>
                Manage events
              </Link>
            </div>

            {next ? (
              <div className={styles.eventCapacity}>
                <div className={styles.capacityNumbers}>
                  <div>
                    <strong>{nextBooked}</strong>
                    <span>registered riders</span>
                  </div>
                  <div className={styles.capacityRemaining}>
                    <strong>{nextCapacity > 0 ? nextLeft : "—"}</strong>
                    <span>{nextCapacity > 0 ? "slots remaining" : "capacity not set"}</span>
                  </div>
                </div>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-label="Upcoming event capacity"
                  aria-valuemin={0}
                  aria-valuemax={nextCapacity || 100}
                  aria-valuenow={nextCapacity > 0 ? Math.min(nextBooked, nextCapacity) : 0}
                >
                  <div className={styles.progressFill} style={{ width: nextCapacity > 0 ? nextFilled + "%" : "0%" }} />
                </div>
                <p className={styles.capacityCaption}>
                  {nextCapacity > 0
                    ? nextFilled + "% of available slots booked"
                    : "Registration capacity is not limited"}
                </p>
              </div>
            ) : (
              <div className={styles.emptyEvent}>
                <span className={styles.emptyEventIcon} aria-hidden="true">↗</span>
                <span>Your next event will appear here once it is published.</span>
              </div>
            )}
          </article>
        </div>
      </section>

      <BusinessRecommendations data={businessInsights} />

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

      <BusinessInsights data={businessInsights} />
    </section>
  );
}
