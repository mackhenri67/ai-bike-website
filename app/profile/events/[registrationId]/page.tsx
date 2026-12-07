import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { getMyEventRegistrationById, listEventAnnouncements } from "@/lib/data/customer/events";
import { canViewEventAnnouncements } from "@/lib/account-orders";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import EventTicketCard from "@/components/customer/EventTicketCard";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Event Details | LNR Cycle Center" };

function dateTime(value: string | null | undefined): string {
  if (!value) return "To be announced";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "To be announced";
  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "long",
    timeStyle: "short",
  });
}

function dateOnly(value: string | null | undefined): string {
  if (!value) return "To be announced";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "To be announced";
  return date.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "long",
  });
}

function statusLabel(status: string, paymentStatus: string): string {
  if (status === "cancelled") return "Registration cancelled";
  if (paymentStatus === "paid") return "Confirmed";
  if (paymentStatus === "rejected") return "Payment rejected";
  if (paymentStatus === "refunded") return "Refunded";
  return "Awaiting payment verification";
}

function paymentMethodLabel(method: string): string {
  return method === "gcash" ? "GCash" : "Cash on Delivery";
}

function paymentStatusLabel(status: string): string {
  switch (status) {
    case "paid": return "Paid";
    case "rejected": return "Rejected";
    case "failed": return "Failed";
    case "refunded": return "Refunded";
    default: return "Pending";
  }
}

function Detail({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === "") return null;
  return <div className={styles.detail}><dt>{label}</dt><dd>{value}</dd></div>;
}

export default async function CustomerEventDetailsPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const { registrationId } = await params;
  const next = "/profile/events/" + encodeURIComponent(registrationId);
  const user = await getUser();
  if (!user) redirect("/login?next=" + encodeURIComponent(next));

  const customer = await getCustomerByAuthUserId(user.id);
  if (!customer) notFound();

  const registrationResult = await getMyEventRegistrationById(registrationId, customer.id);
  if (registrationResult.error) {
    return (
      <>
        <CustomerHeader />
        <main className={styles.page}>
          <div className={styles.container}>
            <Link href="/profile?tab=events" className={styles.backLink}>← Back to My Events</Link>
            <section className={styles.panel}>
              <div className={styles.errorState}>
                <p className={styles.eyebrow}>EVENT DETAILS</p>
                <h1>Event details unavailable</h1>
                <p>{registrationResult.error}</p>
              </div>
            </section>
          </div>
        </main>
        <CustomerFooter />
      </>
    );
  }

  const registration = registrationResult.data;
  if (!registration) notFound();

  const event = registration.event;
  const canShowAnnouncements = canViewEventAnnouncements(registration);
  const announcementsResult = canShowAnnouncements
    ? await listEventAnnouncements([registration.event_id], customer.id)
    : { data: [], error: null };
  const announcements = announcementsResult.data ?? [];
  const status = statusLabel(registration.status, registration.payment_status);
  const isCancelled = registration.status === "cancelled";
  const isEventCancelled = event?.status === "cancelled";
  const isPaid = registration.payment_status === "paid";
  const amount = Number(registration.amount_paid || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const displayedStatus = isEventCancelled ? "Event cancelled" : status;

  return (
    <>
      <CustomerHeader />
      <main className={styles.page}>
        <div className={styles.container}>
          <Link href="/profile?tab=events" className={styles.backLink}>
            <span aria-hidden="true">←</span> My Events
          </Link>

          <header className={styles.pageHeading}>
            <div className={styles.headingCopy}>
              <p className={styles.eyebrow}>EVENT DETAILS</p>
              <h1>{event?.title ?? "Event details"}</h1>
              <p className={styles.headingMeta}>
                Registration {registration.registration_code} <span aria-hidden="true">·</span> Submitted {dateOnly(registration.created_at)}
              </p>
            </div>
            <div className={styles.headingRight}>
              <span className={`${styles.statusPill} ${isCancelled || isEventCancelled ? styles.cancelledPill : isPaid ? styles.confirmedPill : styles.pendingPill}`}>
                <span className={styles.statusDot} aria-hidden="true" />
                {displayedStatus}
              </span>
              {event?.category ? <span className={styles.categoryTag}>{event.category}</span> : null}
            </div>
          </header>

          {isEventCancelled ? (
            <div className={styles.alert} role="status">
              This event has been marked as cancelled by management. Please check your account notifications for further information.
            </div>
          ) : null}

          <section className={styles.overviewPanel} aria-labelledby="overview-title">
            <div className={styles.overviewMedia}>
              {event?.banner_image_url ? (
                <img src={event.banner_image_url} alt="" />
              ) : (
                <div className={styles.overviewPlaceholder}>
                  <span>LNR CYCLE CENTER</span>
                  <strong>EVENT</strong>
                </div>
              )}
            </div>
            <div className={styles.overviewContent}>
              <p className={styles.eyebrow}>EVENT INFORMATION</p>
              <h2 id="overview-title">Event overview</h2>
              <div className={styles.eventFacts}>
                <div className={styles.eventFact}>
                  <span>EVENT DATE &amp; TIME</span>
                  <strong>{dateTime(event?.event_date)}</strong>
                </div>
                <div className={styles.eventFact}>
                  <span>LOCATION</span>
                  <strong>{event?.location ?? "Venue to be announced"}</strong>
                </div>
              </div>
              {event?.description ? (
                <p className={styles.description}>{event.description}</p>
              ) : (
                <p className={styles.muted}>No additional event description has been provided.</p>
              )}
              <dl className={styles.detailGrid}>
                {event?.end_date ? <Detail label="End date and time" value={dateTime(event.end_date)} /> : null}
                <Detail label="Organizer" value={event?.organizer} />
                {event?.capacity ? <Detail label="Event capacity" value={event.capacity.toLocaleString("en-PH")} /> : null}
              </dl>
            </div>
          </section>

          <div className={styles.contentGrid}>
            <div className={styles.mainColumn}>
              <section className={styles.panel} aria-labelledby="registration-title">
                <div className={styles.sectionHeading}>
                  <div>
                    <p className={styles.eyebrow}>YOUR SIGN-UP INFORMATION</p>
                    <h2 id="registration-title">Participant &amp; registration</h2>
                  </div>
                  <span className={`${styles.statusPill} ${isCancelled ? styles.cancelledPill : isPaid ? styles.confirmedPill : styles.pendingPill}`}>
                    {status}
                  </span>
                </div>
                <dl className={styles.detailGrid}>
                  <Detail label="Registered rider" value={registration.rider_name} />
                  <Detail label="Registration category" value={registration.category || "Not recorded"} />
                  <Detail label="Registration code" value={registration.registration_code} />
                  <Detail label="Customer name" value={registration.customer_name} />
                  <Detail label="Plate number" value={registration.plate_number || "Not provided"} />
                  <Detail label="Email address" value={registration.customer_email || "Not provided"} />
                  <Detail label="Phone number" value={registration.customer_phone || "Not provided"} />
                  <Detail label="Emergency contact name" value={registration.emergency_contact_name || registration.emergency_contact || "Not provided"} />
                  <Detail label="Emergency contact number" value={registration.emergency_contact_phone || "Not provided"} />
                  <Detail label="Registration submitted" value={dateTime(registration.created_at)} />
                </dl>
              </section>

              {canShowAnnouncements ? (
                <section className={styles.panel} aria-labelledby="updates-title">
                  <div className={styles.sectionHeading}>
                    <div>
                      <p className={styles.eyebrow}>MANAGEMENT COMMUNICATION</p>
                      <h2 id="updates-title">Event announcements</h2>
                      <p className={styles.sectionDescription}>Updates and instructions from LNR Cycle Center.</p>
                    </div>
                    <span className={styles.count}>{announcements.length}</span>
                  </div>
                  {announcementsResult.error ? (
                    <p className={styles.muted}>Event announcements could not be loaded right now.</p>
                  ) : announcements.length ? (
                    <div className={styles.announcements}>
                      {announcements.map((announcement) => (
                        <article className={styles.announcement} key={announcement.id}>
                          <div className={styles.announcementHeading}>
                            <h3>{announcement.title}</h3>
                            <time dateTime={announcement.created_at}>{dateTime(announcement.created_at)}</time>
                          </div>
                          <p>{announcement.message}</p>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className={styles.emptyAnnouncements}>No announcements yet. Check back here for event instructions, schedule changes, and reminders.</p>
                  )}
                  <p className={styles.reminderNote}>
                    Check your account notifications too for time-sensitive event reminders.
                  </p>
                </section>
              ) : null}
            </div>

            <aside className={styles.sideColumn}>
              <section className={styles.paymentPanel} aria-labelledby="payment-title">
                <p className={styles.eyebrow}>PAYMENT SUMMARY</p>
                <h2 id="payment-title">Registration fee</h2>
                <strong className={styles.grandTotal}>₱{amount}</strong>
                <span className={styles.totalCaption}>Total paid / due</span>
                <div className={styles.paymentStatusRow}>
                  <span>Payment status</span>
                  <strong className={isPaid && !isCancelled ? styles.paymentPaid : styles.paymentPending}>
                    {paymentStatusLabel(registration.payment_status)}
                  </strong>
                </div>
                <dl className={styles.paymentDetails}>
                  <Detail label="Payment method" value={paymentMethodLabel(registration.payment_method)} />
                  {registration.payment_sender_name ? <Detail label="GCash sender" value={registration.payment_sender_name} /> : null}
                  {registration.payment_phone_number ? <Detail label="Payment phone" value={registration.payment_phone_number} /> : null}
                  {registration.reference_number ? <Detail label="Reference number" value={registration.reference_number} /> : null}
                  {registration.reviewed_at ? <Detail label="Last reviewed" value={dateOnly(registration.reviewed_at)} /> : null}
                </dl>
                {registration.rejection_reason ? (
                  <div className={styles.rejection}>
                    <strong>Payment review note</strong>
                    <p>{registration.rejection_reason}</p>
                  </div>
                ) : null}
                {registration.status === "registered" && registration.payment_status !== "paid" ? (
                  <Link href={"/event-payment/" + encodeURIComponent(registration.registration_code)} className={styles.primaryLink}>
                    View payment instructions
                  </Link>
                ) : null}
              </section>
            </aside>
          </div>

          <section className={styles.panel} aria-labelledby="ticket-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>YOUR ENTRY PASS</p>
                <h2 id="ticket-title">Complete e-ticket</h2>
              </div>
              <span className={styles.ticketHint}>Keep this ready on event day</span>
            </div>
            <div className={styles.ticketWrap}>
              <EventTicketCard registration={registration} />
            </div>
          </section>

          <div className={styles.bottomActions}>
            <Link href="/profile?tab=events" className={styles.secondaryLink}>Back to My Events</Link>
            {event?.slug ? <Link href={"/events/" + encodeURIComponent(event.slug)} className={styles.secondaryLink}>View public event page</Link> : null}
          </div>
        </div>
      </main>
      <CustomerFooter />
    </>
  );
}
