"use client";

import { useMemo, useState } from "react";
import styles from "./staff-activity-manager.module.css";

export type StaffActivityEntry = {
  id: string;
  actor_id: string | null;
  actor_name: string;
  actor_email: string | null;
  action: string;
  description: string;
  entity_type: string | null;
  entity_id: string | null;
  entity_label: string | null;
  created_at: string;
};

const ACTION_LABELS: Record<string, string> = {
  page_view: "Page visit",
  order_status_changed: "Order status",
  order_fulfillment_stage_changed: "Fulfillment update",
  gcash_payment_approved: "GCash approved",
  gcash_payment_rejected: "GCash rejected",
  registration_payment_approved: "Registration payment approved",
  registration_payment_rejected: "Registration payment rejected",
  registration_status_changed: "Registration status",
  event_status_changed: "Event status",
  event_announcement_published: "Announcement published",
  event_ticket_checked_in: "Ticket checked in",
  message_sent: "Message sent",
  store_sale_recorded: "Store sale recorded",
  return_reviewed: "Return reviewed",
  return_completion_recorded: "Return completion recorded",
  build_review_removed: "Build review removed",
  internal_note_added: "Internal note added",
};

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function StaffActivityManager({
  entries,
  loadError,
}: {
  entries: StaffActivityEntry[];
  loadError: string | null;
}) {
  const [staffFilter, setStaffFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [search, setSearch] = useState("");

  const staffOptions = useMemo(
    () => Array.from(new Map(entries.map((entry) => [entry.actor_id ?? entry.actor_email ?? entry.actor_name, entry.actor_name])).entries()),
    [entries],
  );
  const actionOptions = useMemo(
    () => Array.from(new Set(entries.map((entry) => entry.action))).sort(),
    [entries],
  );
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries.filter((entry) => {
      const staffKey = entry.actor_id ?? entry.actor_email ?? entry.actor_name;
      if (staffFilter !== "all" && staffKey !== staffFilter) return false;
      if (actionFilter !== "all" && entry.action !== actionFilter) return false;
      if (!query) return true;
      return [
        entry.actor_name,
        entry.actor_email ?? "",
        entry.description,
        entry.entity_label ?? "",
        ACTION_LABELS[entry.action] ?? entry.action,
      ].join(" ").toLowerCase().includes(query);
    });
  }, [entries, staffFilter, actionFilter, search]);

  const performance = useMemo(() => {
    const rows = new Map<string, { name: string; orders: number; payments: number; messages: number; events: number; returns: number; total: number }>();
    for (const entry of entries) {
      const key = entry.actor_id ?? entry.actor_email ?? entry.actor_name;
      const current = rows.get(key) ?? { name: entry.actor_name, orders: 0, payments: 0, messages: 0, events: 0, returns: 0, total: 0 };
      current.total += 1;
      if (["order_status_changed", "order_fulfillment_stage_changed", "internal_note_added"].includes(entry.action)) current.orders += 1;
      if (["gcash_payment_approved", "gcash_payment_rejected", "registration_payment_approved", "registration_payment_rejected"].includes(entry.action)) current.payments += 1;
      if (entry.action === "message_sent") current.messages += 1;
      if (["registration_status_changed", "event_status_changed", "event_announcement_published", "event_ticket_checked_in"].includes(entry.action)) current.events += 1;
      if (["return_reviewed", "return_completion_recorded"].includes(entry.action)) current.returns += 1;
      rows.set(key, current);
    }
    return Array.from(rows.values()).sort((a, b) => b.total - a.total);
  }, [entries]);

  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <div>
          <h2>Account activity history</h2>
          <p>Recent staff account page visits and completed actions, newest first.</p>
        </div>
        <span className={styles.count}>{entries.length} records</span>
      </div>

      {loadError ? (
        <div className={styles.notice} role="alert">{loadError}</div>
      ) : (
        <>
          <section className={styles.performance}>
            <div className={styles.performanceHeading}>
              <div><h3>Staff performance overview</h3><p>Recent workload indicators, grouped by staff member. This snapshot uses the latest 250 activity records.</p></div>
              <span>{performance.length} staff tracked</span>
            </div>
            {performance.length ? (
              <div className={styles.performanceGrid}>
                {performance.map((item) => (
                  <article key={item.name} className={styles.performanceCard}>
                    <strong>{item.name}</strong>
                    <span className={styles.performanceTotal}>{item.total} actions</span>
                    <div><span>Orders <b>{item.orders}</b></span><span>Payments <b>{item.payments}</b></span><span>Messages <b>{item.messages}</b></span><span>Events <b>{item.events}</b></span><span>Returns <b>{item.returns}</b></span></div>
                  </article>
                ))}
              </div>
            ) : <p className={styles.performanceEmpty}>Staff actions will appear here after they are recorded.</p>}
          </section>
          <div className={styles.filters}>
            <label>
              <span>Search activity</span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search staff, action, order, or event…"
              />
            </label>
            <label>
              <span>Staff member</span>
              <select value={staffFilter} onChange={(event) => setStaffFilter(event.target.value)}>
                <option value="all">All staff</option>
                {staffOptions.map(([key, name]) => (
                  <option value={key} key={key}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Activity type</span>
              <select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}>
                <option value="all">All activity</option>
                {actionOptions.map((action) => (
                  <option value={action} key={action}>{ACTION_LABELS[action] ?? action}</option>
                ))}
              </select>
            </label>
          </div>

          {filtered.length === 0 ? (
            <div className={styles.empty}>
              <strong>No activity found</strong>
              <span>Try changing your filters. New staff activity will appear here as it happens.</span>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Staff member</th>
                    <th>Activity</th>
                    <th>Details</th>
                    <th>Related item</th>
                    <th>Date and time</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <strong>{entry.actor_name}</strong>
                        <span>{entry.actor_email ?? "Staff account"}</span>
                      </td>
                      <td><span className={styles.action}>{ACTION_LABELS[entry.action] ?? entry.action}</span></td>
                      <td>{entry.description}</td>
                      <td>{entry.entity_label ?? "—"}</td>
                      <td className={styles.date}>{formatDate(entry.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className={styles.footer}>Showing up to the latest 250 records. Activity is recorded when a staff action succeeds.</p>
        </>
      )}
    </section>
  );
}
