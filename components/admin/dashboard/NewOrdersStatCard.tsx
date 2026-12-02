"use client";

import Link from "next/link";
import { useNewOrders } from "../NewOrdersContext";
import styles from "./NewOrdersStatCard.module.css";

type NewOrdersStatCardProps = {
  /** Server-rendered new-orders count, used as the first-paint fallback. */
  initialCount: number;
};

/**
 * Live "New Orders" summary card. Reads the same real-time count as the
 * Admin sidebar badge so both locations stay synchronized.
 */
export default function NewOrdersStatCard({
  initialCount,
}: NewOrdersStatCardProps) {
  const { count, unreadCount } = useNewOrders();
  const value = count === 0 && initialCount > 0 ? initialCount : count;
  const hasUnread = unreadCount > 0;

  return (
    <Link
      href="/admin/orders"
      className={`${styles.card} ${hasUnread ? styles.cardNew : ""}`}
      aria-label="View new orders"
    >
      <div className={styles.cardTop}>
        <p className={styles.cardLabel}>
          New Orders
          {hasUnread ? (
            <span className={styles.newBadge}>
              {unreadCount > 99 ? "99+" : unreadCount} new
            </span>
          ) : null}
        </p>
        <span className={styles.cardIcon} aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="19"
            height="19"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="5" y="3.5" width="14" height="17" rx="2" />
            <path d="M8.5 8h7M8.5 12h7M8.5 16h4" />
          </svg>
        </span>
      </div>
      <p className={styles.cardValue}>{value}</p>
    </Link>
  );
}
