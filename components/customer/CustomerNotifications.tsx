"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCustomerAccount } from "./CustomerAccountContext";
import styles from "./CustomerNotifications.module.css";

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Customer notification bell and compact dropdown feed. */
export default function CustomerNotifications() {
  const router = useRouter();
  const {
    authenticated,
    ready,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useCustomerAccount();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!ready || !authenticated) return null;

  const unreadLabel = unreadNotificationCount > 0
    ? `, ${unreadNotificationCount} unread`
    : "";

  return (
    <div className={styles.wrapper} ref={wrapperRef}>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((value) => !value)}
        aria-label={`Notifications${unreadLabel}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notifications"
      >
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        {unreadNotificationCount > 0 ? (
          <span className={styles.badge}>
            {unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <section className={styles.panel} role="dialog" aria-label="Notifications">
          <div className={styles.panelHeader}>
            <div>
              <h2>Notifications</h2>
              <p>{unreadNotificationCount > 0 ? `${unreadNotificationCount} unread updates` : "You’re all caught up"}</p>
            </div>
            {unreadNotificationCount > 0 ? (
              <button
                type="button"
                className={styles.markAll}
                onClick={() => void markAllNotificationsRead()}
              >
                Mark all read
              </button>
            ) : null}
          </div>

          {notifications.length > 0 ? (
            <ul className={styles.list}>
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    type="button"
                    className={`${styles.item} ${notification.read_at ? "" : styles.unread}`}
                    onClick={() => {
                      if (!notification.read_at) void markNotificationRead(notification.id);
                      setOpen(false);
                      router.push(notification.href);
                    }}
                  >
                    <span className={styles.itemDot} aria-hidden="true" />
                    <span className={styles.itemContent}>
                      <strong>{notification.title}</strong>
                      <span>{notification.message}</span>
                      <small>{formatNotificationDate(notification.created_at)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.empty}>
              <span className={styles.emptyBell} aria-hidden="true">
                <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                  <path d="M10 21h4" />
                </svg>
              </span>
              <strong>No notifications yet</strong>
              <span>Order, return, refund, and event updates will appear here.</span>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
