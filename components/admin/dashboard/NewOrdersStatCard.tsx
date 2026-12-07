"use client";

import Link from "next/link";
import { useNewOrders } from "../NewOrdersContext";
import styles from "./NewOrdersStatCard.module.css";

type NewOrdersStatCardProps = {
  initialCount: number;
};

export default function NewOrdersStatCard({
  initialCount,
}: NewOrdersStatCardProps) {
  const { count, unreadCount } = useNewOrders();
  const value = count === 0 && initialCount > 0 ? initialCount : count;
  const hasUnread = unreadCount > 0;

  return (
    <Link
      href="/admin/orders?tab=pending"
      className={styles.card}
      aria-label="View new orders"
    >
      <div className={styles.cardTop}>
        <p className={styles.cardLabel}>New Orders</p>
        <span className={styles.cardIcon} aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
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
      <span className={styles.cardFoot}>
        {hasUnread ? (
          <>
            <span className={styles.unreadDot} />
            {unreadCount > 99 ? "99+" : unreadCount} new since your last visit
          </>
        ) : (
          "New customer orders"
        )}
      </span>
    </Link>
  );
}
