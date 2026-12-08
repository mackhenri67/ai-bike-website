"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./StaffNotificationBell.module.css";

type Notification = {
  id: string; notification_type: string; title: string; message: string;
  href: string; read_at: string | null; created_at: string;
};

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes + "m ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h ago";
  return date.toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });
}

export default function StaffNotificationBell() {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadError, setLoadError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/staff-notifications", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Notifications are unavailable.");
      setNotifications(result.notifications ?? []);
      setUnreadCount(Number(result.unreadCount ?? 0));
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Notifications are unavailable.");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 20000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", onFocus); };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const markRead = async (id?: string) => {
    try {
      await fetch("/api/admin/staff-notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { markAll: true }),
      });
      await refresh();
    } catch {
      // The list keeps its last state; it will refresh again on focus.
    }
  };

  const openNotification = async (item: Notification) => {
    if (!item.read_at) await markRead(item.id);
    setOpen(false);
    const href = item.href?.startsWith("/admin/") ? item.href : "/admin/dashboard";
    router.push(href);
  };

  return (
    <div className={styles.root} ref={root}>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => { setOpen((value) => !value); if (!open) void refresh(); }}
        aria-label={unreadCount ? "Notifications, " + unreadCount + " unread" : "Notifications"}
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" /></svg>
        {unreadCount > 0 ? <span className={styles.count}>{unreadCount > 99 ? "99+" : unreadCount}</span> : null}
      </button>

      {open ? (
        <section className={styles.popover} aria-label="Staff notifications">
          <header className={styles.header}>
            <div><strong>Notifications</strong><span>{unreadCount ? unreadCount + " unread" : "You're all caught up"}</span></div>
            {unreadCount > 0 ? <button type="button" onClick={() => void markRead()}>Mark all read</button> : null}
          </header>
          {loadError ? <p className={styles.error}>{loadError}</p> : null}
          {!loadError && notifications.length === 0 ? (
            <div className={styles.empty}><strong>No notifications yet</strong><span>New orders, customer messages, event registrations, and assignments will appear here.</span></div>
          ) : null}
          <ul className={styles.list}>
            {notifications.map((item) => (
              <li key={item.id}>
                <button type="button" className={item.read_at ? styles.item : styles.unreadItem} onClick={() => void openNotification(item)}>
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.copy}><strong>{item.title}</strong><span>{item.message}</span><time dateTime={item.created_at}>{relativeTime(item.created_at)}</time></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
