import type { EventRegistrationRow } from "@/lib/data/types";
import styles from "./EventTicketCard.module.css";

const money = (value: number) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);

function eventDateAndTime(value: string | null | undefined): string {
  if (!value) return "To be announced";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "To be announced";

  const date = new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
  const time = new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(parsed);

  return `${date} · ${time}`;
}

export default function EventTicketCard({
  registration: reg,
}: {
  registration: EventRegistrationRow;
}) {
  const paid = reg.payment_status === "paid";
  const completed = reg.attendance_status === "completed";
  const cancelled =
    reg.status === "cancelled" || reg.event?.status === "cancelled";

  const status = cancelled
    ? "Cancelled"
    : completed
      ? "Completed"
      : paid
        ? "Paid"
        : reg.payment_status === "rejected"
          ? "Payment rejected"
          : reg.proof_screenshot_url
            ? "Awaiting review"
            : "Awaiting payment";

  const statusClass = cancelled
    ? styles.cancelled
    : completed || paid
      ? styles.paid
      : styles.pending;

  // Keep the production check-in URL independent of local environment variables.
  const qrPayload = `https://lnr-cycle-center.vercel.app/admin/event-check-in/${encodeURIComponent(reg.registration_code)}`;
  const qrSrc =
    "https://api.qrserver.com/v1/create-qr-code/?size=288x288&margin=8&format=png&data=" +
    encodeURIComponent(qrPayload);

  const displayRegistrationCode =
    reg.registration_code.length > 16
      ? `${reg.registration_code.slice(0, 15)}…`
      : reg.registration_code;

  const paymentLabel =
    reg.payment_method === "gcash" ? "GCash ref" : "Payment method";
  const paymentValue =
    reg.payment_method === "gcash"
      ? reg.reference_number || "Not provided"
      : "Cash on Delivery";

  return (
    <section className={styles.ticket} aria-label="LNR Cycle Center event e-ticket">
      <header className={styles.header}>
        <div className={styles.heading}>
          <p className={styles.eyebrow}>LNR Cycle Center e-ticket</p>
          <h2 className={styles.eventTitle}>
            {reg.event?.title ?? "Event entry pass"}
          </h2>
        </div>

        <span className={`${styles.status} ${statusClass}`}>
          {paid || completed ? (
            <svg
              className={styles.statusIcon}
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
              <path
                d="m5 8 2 2 4-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
          {status}
        </span>
      </header>

      <div className={styles.body}>
        <div className={styles.qrCard}>
          {cancelled ? (
            <div className={styles.qrUnavailable}>
              <strong>Ticket cancelled</strong>
              <span>This QR code is no longer valid</span>
            </div>
          ) : (
            <img
              className={styles.qrImage}
              src={qrSrc}
              alt={`Check-in QR code for registration ${reg.registration_code}`}
              width={140}
              height={140}
              loading="eager"
            />
          )}
          <strong
            className={styles.registrationCode}
            title={reg.registration_code}
            aria-label={`Registration code ${reg.registration_code}`}
          >
            {displayRegistrationCode}
          </strong>
        </div>

        <dl className={styles.details}>
          <div className={`${styles.field} ${reg.customer_phone ? "" : styles.fieldWide}`}>
            <dt>Rider</dt>
            <dd>{reg.rider_name || "Not provided"}</dd>
          </div>

          {reg.customer_phone ? (
            <div className={styles.field}>
              <dt>Phone number</dt>
              <dd>{reg.customer_phone}</dd>
            </div>
          ) : null}

          <div className={`${styles.field} ${reg.plate_number ? "" : styles.fieldWide}`}>
            <dt>Category</dt>
            <dd>{reg.category || "Not recorded"}</dd>
          </div>

          {reg.plate_number ? (
            <div className={styles.field}>
              <dt>Plate number</dt>
              <dd>{reg.plate_number}</dd>
            </div>
          ) : null}

          <div className={`${styles.field} ${styles.fieldWide}`}>
            <dt>Date &amp; roll out</dt>
            <dd>{eventDateAndTime(reg.event?.event_date)}</dd>
          </div>

          <div className={`${styles.field} ${styles.fieldWide}`}>
            <dt>Start / finish</dt>
            <dd>{reg.event?.location || "To be announced"}</dd>
          </div>
        </dl>
      </div>

      <footer className={styles.footer}>
        <div className={styles.paymentReference}>
          <span className={styles.footerLabel}>{paymentLabel}</span>
          <strong>{paymentValue}</strong>
        </div>
        <strong className={styles.amount}>
          {money(Number(reg.amount_paid) || 0)}
        </strong>
      </footer>
    </section>
  );
}
