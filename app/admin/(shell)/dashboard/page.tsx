import type { Metadata } from "next";
import Link from "next/link";
import RevenueAnalytics from "@/components/admin/dashboard/RevenueAnalytics";
import NewOrdersStatCard from "@/components/admin/dashboard/NewOrdersStatCard";
import BusinessInsights from "@/components/admin/dashboard/BusinessInsights";
import {
  getDashboardStats,
  getRevenueSeries,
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
      width="19"
      height="19"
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

/**
 * Dashboard content area. Summary cards, revenue analytics, and business
 * insights are computed from the live database. The shared Admin shell
 * supplies the sidebar and header.
 */
export default async function AdminDashboardPage() {
  const [statsResult, dailyRevenue, weeklyRevenue, monthlyRevenue, businessInsights] =
    await Promise.all([
      getDashboardStats(),
      getRevenueSeries("daily"),
      getRevenueSeries("weekly"),
      getRevenueSeries("monthly"),
      getBusinessInsights(),
    ]);

  const stats = statsResult.data;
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

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>Dashboard</h1>
      <p className={styles.pageDescription}>
        A clear view of orders, inventory, sales, and upcoming activity.
      </p>

      <section className={styles.stats} aria-label="Business overview">
        {statsCards.length > 0 ? (
          <>
            <NewOrdersStatCard initialCount={stats?.newOrders ?? 0} />
            {statsCards.map((stat) => (
              <div key={stat.label} className={styles.card}>
                <div className={styles.cardTop}>
                  <p className={styles.cardLabel}>{stat.label}</p>
                  <span className={styles.cardIcon}>
                    <StatIcon name={stat.icon} />
                  </span>
                </div>
                <p className={styles.cardValue}>{stat.value}</p>
              </div>
            ))}
          </>
        ) : (
          <div className={styles.card}>
            <p className={styles.cardLabel}>
              {statsResult.error ?? "Dashboard unavailable"}
            </p>
          </div>
        )}
      </section>

      <section className={styles.operationsSection} aria-label="Priority actions and upcoming events">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 className={styles.sectionHeading}>Operational overview</h2>
            <p className={styles.sectionDescription}>
              Keep track of items that may need attention and your next scheduled event.
            </p>
          </div>
        </div>

        <div className={styles.panels}>
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <div>
                <span className={styles.panelEyebrow}>ACTION REQUIRED</span>
                <h3 className={styles.panelTitle}>Needs attention</h3>
                <p className={styles.panelMeta}>
                  Review pending activity and inventory issues.
                </p>
              </div>
            </div>

            <ul className={styles.attentionList}>
              <li className={styles.attentionItem}>
                <span className={styles.attentionLabel}>
                  Event sign ups awaiting payment
                </span>
                <Link
                  href="/admin/registrations"
                  className={styles.attentionLink}
                >
                  {stats?.pendingSignups ?? 0} riders
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionLabel}>
                  Products out of stock
                </span>
                <Link href="/admin/products" className={styles.attentionLink}>
                  {businessInsights.error
                    ? "—"
                    : businessInsights.inventory.outOfStock}{" "}
                  items
                </Link>
              </li>
              <li className={styles.attentionItem}>
                <span className={styles.attentionLabel}>
                  Draft events not yet published
                </span>
                <Link href="/admin/events" className={styles.attentionLink}>
                  {stats?.draftEvents ?? 0} events
                </Link>
              </li>
            </ul>
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <div>
                <span className={styles.panelEyebrow}>EVENT SCHEDULE</span>
                <h3 className={styles.panelTitle}>
                  {next ? next.title : "No upcoming events"}
                </h3>
                <p className={styles.panelMeta}>
                  {next
                    ? `${formatEventDateLong(next.eventDate)} · ${formatEventTime(next.eventDate)}`
                    : "Publish an event to start taking sign ups."}
                </p>
              </div>
              <Link href="/admin/events" className={styles.manageButton}>
                Manage events
              </Link>
            </div>

            {next ? (
              <>
                <div className={styles.progressRow}>
                  <p className={styles.progressValue}>{nextBooked}</p>
                  <p className={styles.progressMeta}>
                    of {nextCapacity || "—"} slots ·{" "}
                    {nextCapacity > 0 ? `${nextLeft} left` : "No capacity limit"}
                  </p>
                </div>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-label="Upcoming event capacity"
                  aria-valuemin={0}
                  aria-valuemax={nextCapacity || 100}
                  aria-valuenow={nextCapacity > 0 ? Math.min(nextBooked, nextCapacity) : 0}
                >
                  <div
                    className={styles.progressFill}
                    style={{ width: `${nextFilled}%` }}
                  />
                </div>
                <p className={styles.capacityCaption}>
                  {nextCapacity > 0
                    ? `${nextFilled}% of available slots booked`
                    : "Registration capacity is not limited"}
                </p>
              </>
            ) : null}
          </section>
        </div>
      </section>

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
      />

      <BusinessInsights data={businessInsights} />
    </section>
  );
}
