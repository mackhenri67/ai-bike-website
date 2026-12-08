"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addOrderInternalNoteAction, assignOrderToStaffAction } from "@/app/admin/(shell)/work-queue/actions";
import styles from "./WorkQueueManager.module.css";

export type WorkQueueStaff = { id: string; name: string; email: string };
export type WorkQueueNote = {
  id: string; author_id: string | null; author_name: string; author_email: string | null;
  author_role: "admin" | "staff"; note: string; created_at: string;
};
export type WorkQueueOrder = {
  id: string; orderNumber: string; customer: string; total: number;
  status: string; paymentStatus: string; createdAt: string;
  assignedStaffId: string | null; assignedStaffName: string | null; notes: WorkQueueNote[];
};

function peso(value: number) {
  return "₱" + value.toLocaleString("en-PH", { maximumFractionDigits: 2 });
}
function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short",
  });
}

export default function WorkQueueManager({
  orders, staff, isAdmin, currentUserId, loadError,
}: {
  orders: WorkQueueOrder[]; staff: WorkQueueStaff[]; isAdmin: boolean;
  currentUserId: string; loadError: string | null;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [pendingOrder, setPendingOrder] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (filter === "unassigned" && order.assignedStaffId) return false;
      if (filter === "assigned" && !order.assignedStaffId) return false;
      if (term && !(order.orderNumber + " " + order.customer).toLowerCase().includes(term)) return false;
      return true;
    });
  }, [orders, query, filter]);

  const assign = (orderId: string, staffId: string) => {
    setPendingOrder(orderId);
    setFeedback((current) => ({ ...current, [orderId]: "" }));
    startTransition(async () => {
      const result = await assignOrderToStaffAction(orderId, staffId);
      setPendingOrder(null);
      if (result.error) {
        setFeedback((current) => ({ ...current, [orderId]: result.error ?? "Assignment failed." }));
        return;
      }
      router.refresh();
    });
  };

  const addNote = (orderId: string) => {
    const note = (draftNotes[orderId] ?? "").trim();
    if (!note || isPending) return;
    setPendingOrder(orderId);
    setFeedback((current) => ({ ...current, [orderId]: "" }));
    startTransition(async () => {
      const result = await addOrderInternalNoteAction(orderId, note);
      setPendingOrder(null);
      if (result.error) {
        setFeedback((current) => ({ ...current, [orderId]: result.error ?? "Note could not be saved." }));
        return;
      }
      setDraftNotes((current) => ({ ...current, [orderId]: "" }));
      router.refresh();
    });
  };

  return (
    <section className={styles.panel}>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <span>Find an order</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Order number or customer name" />
        </label>
        <label className={styles.filter}>
          <span>Show</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">All visible work</option>
            <option value="assigned">Assigned orders</option>
            {isAdmin ? <option value="unassigned">Unassigned orders</option> : null}
          </select>
        </label>
        <span className={styles.resultCount}>{visible.length} orders</span>
      </div>

      {loadError ? <p className={styles.warning} role="alert">{loadError}</p> : null}
      {!loadError && visible.length === 0 ? (
        <div className={styles.empty}>
          <strong>{isAdmin ? "No orders match this view" : "No orders assigned to you yet"}</strong>
          <span>{isAdmin ? "Try another filter or search term." : "Your administrator can assign an order to you from this workspace."}</span>
        </div>
      ) : null}

      <div className={styles.list}>
        {visible.map((order) => (
          <article className={styles.orderCard} key={order.id}>
            <div className={styles.orderTop}>
              <div className={styles.orderInfo}>
                <span className={styles.orderLabel}>ORDER {order.orderNumber}</span>
                <h2>{order.customer}</h2>
                <p>{dateLabel(order.createdAt)} <span>·</span> {peso(order.total)}</p>
              </div>
              <div className={styles.statuses}>
                <span className={styles.status} data-status={order.status}>{order.status.replaceAll("_", " ")}</span>
                <span className={styles.payment}>Payment: {order.paymentStatus}</span>
              </div>
            </div>

            <div className={styles.assignmentRow}>
              <div>
                <span className={styles.fieldLabel}>Assigned staff</span>
                <strong>{order.assignedStaffName ?? "Unassigned"}</strong>
              </div>
              {isAdmin ? (
                <label className={styles.assignControl}>
                  <span>Change assignment</span>
                  <select
                    value={order.assignedStaffId ?? ""}
                    onChange={(event) => assign(order.id, event.target.value)}
                    disabled={isPending && pendingOrder === order.id}
                  >
                    <option value="">Unassigned</option>
                    {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                  </select>
                </label>
              ) : null}
            </div>

            <div className={styles.notesArea}>
              <div className={styles.notesHeading}>
                <strong>Internal notes</strong>
                <span>{order.notes.length} updates</span>
              </div>
              {order.notes.length ? (
                <ul className={styles.noteList}>
                  {order.notes.slice(0, 5).map((note) => (
                    <li key={note.id}>
                      <div><strong>{note.author_name}</strong><time dateTime={note.created_at}>{dateLabel(note.created_at)}</time></div>
                      <p>{note.note}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.noNotes}>No internal notes yet. Use this space for team handoffs and customer follow-ups.</p>}
              <div className={styles.noteComposer}>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={draftNotes[order.id] ?? ""}
                  onChange={(event) => setDraftNotes((current) => ({ ...current, [order.id]: event.target.value }))}
                  placeholder="Add a private note for the LNR team…"
                />
                <button type="button" onClick={() => addNote(order.id)} disabled={isPending || !(draftNotes[order.id] ?? "").trim()}>
                  {isPending && pendingOrder === order.id ? "Saving…" : "Add note"}
                </button>
              </div>
              {feedback[order.id] ? <p className={styles.feedback} role="alert">{feedback[order.id]}</p> : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
