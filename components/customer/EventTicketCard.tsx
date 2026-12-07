import Link from "next/link";
import type { EventRegistrationRow } from "@/lib/data/types";
import styles from "./EventTicketCard.module.css";

const money = (v: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(v);
const date = (v: string) => new Date(v).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "long", timeStyle: "short" });

export default function EventTicketCard({ registration: reg }: { registration: EventRegistrationRow }) {
  const paid = reg.payment_status === "paid";
  const cancelled = reg.status === "cancelled";
  const completed = reg.attendance_status === "completed";
  const status = cancelled ? "Cancelled" : completed ? "Completed" : paid ? "Confirmed" : reg.payment_status === "rejected" ? "Payment rejected" : reg.proof_screenshot_url ? "Awaiting review" : "Awaiting payment";
  // QR scanners open this URL; the server verifies the administrator session before completing a ticket.
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://lnr-cycle-center.vercel.app").replace(/\/+$/, "");
  const qrPayload = `${siteUrl}/admin/event-check-in/${encodeURIComponent(reg.registration_code)}`;
  const qrSrc = "https://api.qrserver.com/v1/create-qr-code/?size=288x288&margin=8&format=png&data=" + encodeURIComponent(qrPayload);

  return (
    <section className={styles.ticket} aria-label="Event entry pass">
      <header className={styles.ticketHeader}>
        <div className={styles.brandRow}>
          <span className={styles.brandMark}>LNR</span>
          <div className={styles.brandCopy}><strong>LNR CYCLE CENTER</strong><span>OFFICIAL EVENT E-TICKET</span></div>
          <span className={`${styles.statusBadge} ${cancelled ? styles.cancelled : paid || completed ? styles.paid : styles.pending}`}>{status}</span>
        </div>
        <h2 className={styles.eventTitle}>{reg.event?.title ?? "Event entry pass"}</h2>
        <p className={styles.eventMeta}>
          {reg.event?.event_date ? date(reg.event.event_date) : "Event date to be announced"}
          {reg.event?.location ? <><span aria-hidden="true"> • </span>{reg.event.location}</> : null}
        </p>
      </header>

      <div className={styles.qrSection}>
        {cancelled ? (
          <div className={styles.qrUnavailable}><strong>This ticket is no longer valid</strong><span>The registration has been cancelled.</span></div>
        ) : (
          <>
            <div className={styles.qrFrame}>
              <img src={qrSrc} alt={`QR code for registration ${reg.registration_code}`} width={240} height={240} loading="eager" />
            </div>
            <strong className={styles.registrationCode}>{reg.registration_code}</strong>
            <span className={styles.qrCaption}>SCAN OR PRESENT THIS CODE AT EVENT CHECK-IN</span>
          </>
        )}
      </div>

      <div className={styles.feeBlock}>
        <span className={styles.feeLabel}>REGISTRATION FEE</span>
        <strong className={styles.feeValue}>{money(Number(reg.amount_paid) || 0)}</strong>
      </div>

      <div className={styles.scanNotice}>
        {cancelled ? "This cancelled registration cannot be used for event entry." : completed ? "Your event attendance has been marked as completed." : paid ? "Your registration is confirmed. Keep this ticket ready and present the QR code at the event booth." : "Your QR identifies your registration. Event entry is subject to payment verification."}
      </div>

      {!cancelled && !paid ? (
        <div className={styles.paymentAction}>
          <p>{reg.proof_screenshot_url && reg.payment_status !== "rejected" ? "Your payment proof is awaiting verification." : "Complete your payment to confirm your event slot."}</p>
          <Link href={`/event-payment/${encodeURIComponent(reg.registration_code)}`} className={styles.payButton}>View payment</Link>
        </div>
      ) : null}

      <section className={styles.infoSection} aria-labelledby="ticket-info-title">
        <h3 id="ticket-info-title">Entry Information</h3>
        <dl className={styles.infoGrid}>
          <div className={styles.infoItem}><dt>Participant</dt><dd>{reg.rider_name || "Not provided"}</dd></div>
          <div className={styles.infoItem}><dt>Registration category</dt><dd>{reg.category || "Not recorded"}</dd></div>
          <div className={styles.infoItem}><dt>Event date &amp; time</dt><dd>{reg.event?.event_date ? date(reg.event.event_date) : "To be announced"}</dd></div>
          <div className={styles.infoItem}><dt>Venue</dt><dd>{reg.event?.location || "To be announced"}</dd></div>
          <div className={styles.infoItem}><dt>Emergency contact</dt><dd>{reg.emergency_contact_name || reg.emergency_contact || "Not provided"}{reg.emergency_contact_phone ? <><br />{reg.emergency_contact_phone}</> : null}</dd></div>
          <div className={styles.infoItem}><dt>Account contact</dt><dd>{reg.customer_email || "Not provided"}{reg.customer_phone ? <><br />{reg.customer_phone}</> : null}</dd></div>
          <div className={styles.infoItem}><dt>Registration date</dt><dd>{date(reg.created_at)}</dd></div>
          <div className={styles.infoItem}><dt>Payment status</dt><dd>{reg.payment_status}</dd></div>
          <div className={styles.infoItem}><dt>Attendance status</dt><dd>{completed ? "Completed" : "Not checked in"}</dd></div>
          <div className={styles.infoItemWide}><dt>GCash reference</dt><dd>{reg.reference_number || "Not supplied"}</dd></div>
        </dl>
      </section>

      {reg.proof_screenshot_url ? (
        <details className={styles.proof}>
          <summary>View payment proof</summary>
          <img src={reg.proof_screenshot_url} alt="Your submitted payment proof" className={styles.proofImg} />
        </details>
      ) : null}

      <footer className={styles.ticketFooter}><span>KEEP THIS E-TICKET FOR EVENT DAY</span><span>Registration code: {reg.registration_code}</span></footer>
    </section>
  );
}
