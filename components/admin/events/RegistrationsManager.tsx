"use client";
import RecordPreviewButton from "@/components/admin/RecordPreviewButton";
import GcashRefundManager from "@/components/admin/GcashRefundManager";
import { Fragment, useEffect, useMemo, useState } from "react";
import { orderDateLabel, orderDay } from "@/lib/order-management";
import { reviewRegistrationAction, updateRegistrationStatusAction } from "@/app/admin/(shell)/registrations/actions";
import type { EventRegistrationRow, RegistrationPaymentStatus, RegistrationStatus } from "@/lib/data/types";
import { canCancelEventRegistration, isPaidEventTicketAwaitingCheckIn } from "@/lib/account-orders";
import styles from "./RegistrationsManager.module.css";
import { CloseIcon, SearchIcon } from "./icons";

type TabId = "all" | RegistrationPaymentStatus | "completed" | "cancelled" | "returns";
const TABS: { id: TabId; label: string }[] = [
  { id: "all", label: "All" }, { id: "pending", label: "Pending" },
  { id: "paid", label: "Paid" }, { id: "rejected", label: "Rejected" },
  { id: "completed", label: "Completed" }, { id: "cancelled", label: "Cancelled" },
  { id: "returns", label: "Refunds" },
];
const PAYMENT_LABELS: Record<RegistrationPaymentStatus, string> = {
  pending: "Pending Verification", paid: "Paid", rejected: "Rejected", failed: "Failed", refunded: "Refunded",
};
const formatPeso = (value: number) => `₱${value.toLocaleString("en-US")}`;
const formatDate = (value: string) => new Date(value).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
type RegistrationsManagerProps = { initialRegistrations: EventRegistrationRow[]; error?: string | null; canManageRefunds?: boolean };

export default function RegistrationsManager({ initialRegistrations, error: initialError, canManageRefunds=false }: RegistrationsManagerProps) {
  const [registrations, setRegistrations] = useState<EventRegistrationRow[]>(initialRegistrations);
  useEffect(() => { setRegistrations(initialRegistrations); }, [initialRegistrations]);
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("all");
  const [reviewing, setReviewing] = useState<EventRegistrationRow | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingIn, setCheckingIn] = useState<EventRegistrationRow | null>(null);
  const [checkingInBusy, setCheckingInBusy] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [enlarged, setEnlarged] = useState(false);
  const error = actionError ?? initialError ?? null;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return registrations.filter((reg) => {
      if (activeTab === "returns") {
        if (!reg.gcash_refund_pending) return false;
      } else if (reg.gcash_refund_pending) {
        return false;
      }

      if (activeTab === "cancelled") {
        if (reg.status !== "cancelled") return false;
      } else if (activeTab === "completed") {
        if (reg.attendance_status !== "completed") return false;
      } else if (activeTab === "paid") {
        if (!isPaidEventTicketAwaitingCheckIn(reg)) return false;
      } else if (activeTab !== "all" && activeTab !== "returns" && reg.payment_status !== activeTab) {
        return false;
      }
      if (!q) return true;
      return reg.registration_code.toLowerCase().includes(q) || reg.rider_name.toLowerCase().includes(q) ||
        (reg.event?.title ?? "").toLowerCase().includes(q) || (reg.emergency_contact_name ?? "").toLowerCase().includes(q) ||
        (reg.emergency_contact_phone ?? "").toLowerCase().includes(q);
    });
  }, [registrations, query, activeTab]);

  const countsByDay = useMemo(() => {
    const counts = new Map<string, number>();
    for (const registration of visible) {
      const day = orderDay(registration.created_at);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return counts;
  }, [visible]);
  const openReview = (reg: EventRegistrationRow) => { setRejectReason(""); setActionError(null); setEnlarged(false); setReviewing(reg); };
  const closeReview = () => { setReviewing(null); setBusy(false); setRejectReason(""); setEnlarged(false); };
  const handleReview = async (decision: "paid" | "rejected") => {
    if (!reviewing) return;
    setBusy(true); setActionError(null);
    const result = await reviewRegistrationAction(reviewing.id, decision, decision === "rejected" ? rejectReason || null : null);
    if (result.error) { setActionError(result.error); setBusy(false); return; }
    const reviewedId = reviewing.id;
    setRegistrations((current) => current.map((reg) => reg.id === reviewedId ? {
      ...reg, payment_status: decision === "paid" ? "paid" : "rejected",
      status: reg.status,
      gcash_refund_pending: decision === "rejected" ? false : reg.gcash_refund_pending,
      rejection_reason: decision === "rejected" ? rejectReason || null : null,
    } : reg));
    setBusy(false); closeReview();
  };
  const handleStatus = async (reg: EventRegistrationRow, status: RegistrationStatus) => {
    setActionError(null);
    const result = await updateRegistrationStatusAction(reg.id, status);
    if (result.error) { setActionError(result.error); return; }
    setRegistrations((current) => current.map((r) => r.id === reg.id ? { ...r, status } : r));
  };
  const confirmManualCheckIn = async () => {
    if (!checkingIn || checkingInBusy) return;
    setCheckingInBusy(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/admin/event-check-in/${encodeURIComponent(checkingIn.registration_code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      const payload = await response.json() as { status?: string; completedAt?: string | null; error?: string };
      if (!response.ok) throw new Error(payload.error || "The rider could not be checked in.");
      setRegistrations((current) => current.map((reg) => reg.id === checkingIn.id ? {
        ...reg,
        attendance_status: "completed",
        completed_at: payload.completedAt ?? new Date().toISOString(),
      } : reg));
      setCheckingIn(null);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "The rider could not be checked in. Please try again.");
    } finally {
      setCheckingInBusy(false);
    }
  };

  return <div className={styles.wrapper}>
    <div className={styles.toolbar}><div className={styles.searchBox}><SearchIcon size={16} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code, rider, event…" className={styles.search} /></div></div>
    <div className={styles.tabs}>{TABS.map((tab) => <button key={tab.id} type="button" className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ""}`} onClick={() => setActiveTab(tab.id)}>{tab.label}</button>)}</div>
    {error ? <p className={styles.error}>{error}</p> : null}
    {visible.length === 0 ? <p className={styles.empty}>No registrations found.</p> : <div className={styles.tableWrap}><table className={styles.table}>
      <thead><tr><th>Code</th><th>Event</th><th>Rider</th><th>Amount</th><th>Payment</th><th>Attendance</th><th>Actions</th></tr></thead>
      <tbody>{visible.map((reg, index) => (
        <Fragment key={reg.id}>
          {index === 0 || orderDay(reg.created_at) !== orderDay(visible[index - 1].created_at) ? (
            <tr className={styles.dateSection}>
              <td colSpan={7}>
                <div className={styles.dateHeadingContent}>
                  <span>{orderDateLabel(reg.created_at)}</span>
                  <span className={styles.dateHeadingCount}>{countsByDay.get(orderDay(reg.created_at)) ?? 1} {(countsByDay.get(orderDay(reg.created_at)) ?? 1) === 1 ? "signup" : "signups"}</span>
                </div>
              </td>
            </tr>
          ) : null}
          <tr>
        <td className={styles.mono}>{reg.registration_code}</td><td>{reg.event?.title ?? "—"}</td>
        <td>{reg.rider_name}
          {(reg.emergency_contact_name || reg.emergency_contact_phone) ? <p className={styles.emergencyContact}>Emergency contact: {reg.emergency_contact_name || "—"}<br />Phone: {reg.emergency_contact_phone || "—"}</p> : reg.emergency_contact ? <p className={styles.emergencyContact}>Emergency: {reg.emergency_contact}</p> : null}
        </td>
        <td>{formatPeso(Number(reg.amount_paid) || 0)}</td>
        <td><span className={`${styles.payBadge} ${styles[`pay_${reg.payment_status}`]}`}>{reg.gcash_refund_pending ? "Refund requested" : PAYMENT_LABELS[reg.payment_status]}</span></td>
        <td><span className={`${styles.attendanceBadge} ${reg.gcash_refund_pending ? styles.attendancePending : reg.attendance_status === "completed" ? styles.attendanceCompleted : styles.attendancePending}`}>{reg.gcash_refund_pending ? "Refund pending" : reg.status === "cancelled" ? "Cancelled" : reg.attendance_status === "completed" ? "Completed" : "Not checked in"}</span></td>
        <td><div className={styles.actionsCell}><RecordPreviewButton kind="signup" record={reg} />
          <button type="button" className={styles.viewButton} onClick={() => openReview(reg)}>{reg.payment_status === "paid" ? "View" : "Review Payment"}</button>
          {isPaidEventTicketAwaitingCheckIn(reg) && reg.event?.status !== "cancelled" ? (
            <button type="button" className={styles.attendButton} onClick={() => { setActionError(null); setCheckingIn(reg); }}>Manual check-in</button>
          ) : null}
          {canCancelEventRegistration(reg) ? <button type="button" className={styles.cancelButton} onClick={() => void handleStatus(reg, "cancelled")}>Cancel</button> : null}
          {canManageRefunds && reg.gcash_refund_pending ?
            <GcashRefundManager type="event" resourceId={reg.id} reference={reg.registration_code}/> : null}
        </div></td>
          </tr>
        </Fragment>
      ))}</tbody></table></div>}
    {reviewing ? <div className={styles.overlay} role="dialog" aria-modal="true"><div className={styles.modal}>
      <div className={styles.modalHeader}><h2 className={styles.modalTitle}>Registration {reviewing.registration_code}</h2><button type="button" className={styles.modalClose} onClick={closeReview} aria-label="Close"><CloseIcon size={20} /></button></div>
      <dl className={styles.facts}>
        <div><dt>Event</dt><dd>{reviewing.event?.title ?? "—"}</dd></div><div><dt>Rider</dt><dd>{reviewing.rider_name}</dd></div>
        <div><dt>Registration category</dt><dd>{reviewing.category || "—"}</dd></div>
        {(reviewing.emergency_contact_name || reviewing.emergency_contact_phone) ? <>
          <div><dt>Emergency contact name</dt><dd>{reviewing.emergency_contact_name || "—"}</dd></div>
          <div><dt>Emergency contact phone</dt><dd>{reviewing.emergency_contact_phone || "—"}</dd></div>
        </> : reviewing.emergency_contact ? <div><dt>Emergency contact (legacy record)</dt><dd>{reviewing.emergency_contact}</dd></div> : null}
        <div><dt>Amount</dt><dd>{formatPeso(Number(reviewing.amount_paid) || 0)}</dd></div><div><dt>Date</dt><dd>{formatDate(reviewing.created_at)}</dd></div>
        <div><dt>Attendance</dt><dd>{reviewing.attendance_status === "completed" ? "Completed" : "Not checked in"}</dd></div>
        {reviewing.completed_at ? <div><dt>Completed at</dt><dd>{formatDate(reviewing.completed_at)}</dd></div> : null}
        {reviewing.customer_name ? <div><dt>Customer</dt><dd>{reviewing.customer_name}</dd></div> : null}
        {reviewing.customer_phone ? <div><dt>Customer phone</dt><dd>{reviewing.customer_phone}</dd></div> : null}
      </dl>
      <dl><dt>GCash sender</dt><dd>{reviewing.payment_sender_name || "—"}</dd><dt>GCash phone</dt><dd>{reviewing.payment_phone_number || "—"}</dd><dt>Payment reference</dt><dd>{reviewing.reference_number || "—"}</dd></dl>
      {reviewing.proof_screenshot_url ? <div className={styles.proof}><span className={styles.proofLabel}>Payment screenshot</span><img src={reviewing.proof_screenshot_url} alt="GCash payment screenshot" className={styles.proofImg} onClick={() => setEnlarged(true)} /></div> : <p className={styles.noPayment}>No payment screenshot has been submitted yet.</p>}
      {error ? <p className={styles.error}>{error}</p> : null}
      {reviewing.payment_status !== "paid" ? <><label className={styles.rejectField}><span>Rejection reason (optional)</span><textarea className={styles.textarea} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={2} placeholder="e.g. Screenshot does not match the registration amount" /></label>
        <div className={styles.modalActions}><button type="button" className={styles.approvePaymentButton} disabled={busy} onClick={() => void handleReview("paid")}>{busy ? "Saving…" : "Approve Payment"}</button><button type="button" className={styles.rejectPaymentButton} disabled={busy} onClick={() => void handleReview("rejected")}>Reject Payment</button></div></> : <p className={styles.paidNote}>This payment has been approved and the registration is confirmed.</p>}
      <div className={styles.modalFooter}><button type="button" className={styles.modalCancelButton} onClick={closeReview}>Close</button></div>
    </div></div> : null}
    {checkingIn ? <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="manual-check-in-title">
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle} id="manual-check-in-title">Manually check in rider?</h2>
          <button type="button" className={styles.modalClose} onClick={() => { if (!checkingInBusy) setCheckingIn(null); }} aria-label="Close" disabled={checkingInBusy}><CloseIcon size={20} /></button>
        </div>
        <p className={styles.manualCheckInText}>This records the rider as having arrived at the event. Use this when the rider is physically present but their QR ticket cannot be scanned.</p>
        <dl className={styles.facts}>
          <div><dt>Event</dt><dd>{checkingIn.event?.title ?? "—"}</dd></div>
          <div><dt>Rider</dt><dd>{checkingIn.rider_name}</dd></div>
          <div><dt>Registration code</dt><dd>{checkingIn.registration_code}</dd></div>
          <div><dt>Payment</dt><dd>Approved</dd></div>
        </dl>
        <div className={styles.modalActions}>
          <button type="button" className={styles.approvePaymentButton} onClick={() => void confirmManualCheckIn()} disabled={checkingInBusy}>{checkingInBusy ? "Recording check-in…" : "Confirm check-in"}</button>
          <button type="button" className={styles.modalCancelButton} onClick={() => setCheckingIn(null)} disabled={checkingInBusy}>Go back</button>
        </div>
      </div>
    </div> : null}
    {enlarged && reviewing?.proof_screenshot_url ? <div className={styles.enlargeOverlay} onClick={() => setEnlarged(false)} role="presentation"><button type="button" className={styles.enlargeClose} onClick={() => setEnlarged(false)} aria-label="Close enlarged screenshot"><CloseIcon size={22} /></button><img src={reviewing.proof_screenshot_url} alt="Enlarged GCash payment screenshot" className={styles.enlargedImage} /></div> : null}
  </div>;
}
