import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { getMyEventRegistrationById, listEventAnnouncements } from "@/lib/data/customer/events";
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
              <h1>Event details unavailable</h1>
              <p>{registrationResult.error}</p>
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
  const announcementsResult = await listEventAnnouncements([registration.event_id]);
  const announcements = announcementsResult.data ?? [];
  const status = statusLabel(registration.status, registration.payment_status);
  const isCancelled = registration.status === "cancelled";
  const isEventCancelled = event?.status === "cancelled";

  return (
    <>
      <CustomerHeader />
      <main className={styles.page}>
        <div className={styles.container}>
          <Link href="/profile?tab=events" className={styles.backLink}>
            <span aria-hidden="true">←</span> My Events
          </Link>

          <header className={styles.hero}>
            {event?.banner_image_url ? (
              <img className={styles.heroImage} src={event.banner_image_url} alt="" />
            ) : null}
            <div className={styles.heroShade} />
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}>REGISTERED EVENT</p>
              <h1>{event?.title ?? "Event details"}</h1>
              <div className={styles.heroMeta}>
                <span>{dateTime(event?.event_date)}</span>
                <span>{event?.location ?? "Venue to be announced"}</span>
              </div>
            </div>
            <span className={styles.heroStatus}>{isEventCancelled ? "Event cancelled" : status}</span>
          </header>

          {isEventCancelled ? (
            <div className={styles.alert} role="status">
              This event has been marked as cancelled by management. Please check your notifications for further information.
            </div>
          ) : null}

          <div className={styles.columns}>
            <div className={styles.mainColumn}>
              <section className={styles.panel} aria-labelledby="overview-title">
                <div className={styles.sectionHeading}>
                  <div>
                    <p className={styles.eyebrow}>EVENT INFORMATION</p>
                    <h2 id="overview-title">Event overview</h2>
                  </div>
                  {event?.category ? <span className={styles.categoryTag}>{event.category}</span> : null}
                </div>
                {event?.description ? (
                  <p className={styles.description}>{event.description}</p>
                ) : (
                  <p className={styles.muted}>No additional event description has been provided.</p>
                )}
                <dl className={styles.detailGrid}>
                  <Detail label="Event date and time" value={dateTime(event?.event_date)} />
                  {event?.end_date ? <Detail label="End date and time" value={dateTime(event.end_date)} /> : null}
                  <Detail label="Venue" value={event?.location} />
                  <Detail label="Organizer" value={event?.organizer} />
                  {event?.capacity ? <Detail label="Event capacity" value={event.capacity.toLocaleString("en-PH")} /> : null}
                </dl>
              </section>

              <section className={styles.panel} aria-labelledby="participant-title">
                <div className={styles.sectionHeading}>
                  <div>
                    <p className={styles.eyebrow}>YOUR REGISTRATION</p>
                    <h2 id="participant-title">Participant details</h2>
                  </div>
                  <span className={styles.registrationCode}>{registration.registration_code}</span>
                </div>
                <dl className={styles.detailGrid}>
                  <Detail label="Registered rider" value={registration.rider_name} />
                  <Detail label="Registration category" value={registration.category || "Not recorded"} />
                  <Detail label="Plate number" value={registration.plate_number || "Not provided"} />
                  <Detail label="Customer name" value={registration.customer_name} />
                  <Detail label="Email address" value={registration.customer_email || "Not provided"} />
                  <Detail label="Phone number" value={registration.customer_phone || "Not provided"} />
                  <Detail label="Emergency contact name" value={registration.emergency_contact_name || registration.emergency_contact || "Not provided"} />
                  <Detail label="Emergency contact number" value={registration.emergency_contact_phone || "Not provided"} />
                  <Detail label="Registration submitted" value={dateTime(registration.created_at)} />
                </dl>
              </section>

              <section className={styles.panel} aria-labelledby="updates-title">
                <div className={styles.sectionHeading}>
                  <div>
                    <p className={styles.eyebrow}>MANAGEMENT COMMUNICATION</p>
                    <h2 id="updates-title">Event announcements</h2>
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
                  <p className={styles.muted}>There are no announcements for this event yet. Updates from management will appear here.</p>
                )}
                <div className={styles.reminderNote}>
                  <strong>Event reminders</strong>
                  <p>Check your account notifications for reminders and time-sensitive updates from LNR Cycle Center.</p>
                </div>
              </section>
            </div>

            <aside className={styles.sideColumn}>
              <section className={styles.panel} aria-labelledby="registration-status-title">
                <p className={styles.eyebrow}>REGISTRATION STATUS</p>
                <h2 id="registration-status-title">{status}</h2>
                <span className={isCancelled ? styles.cancelledPill : registration.payment_status === "paid" ? styles.paidPill : styles.pendingPill}>
                  {isCancelled ? "Cancelled" : registration.payment_status === "paid" ? "Confirmed" : "Needs attention"}
                </span>
                <dl className={styles.summaryList}>
                  <div><dt>Registration code</dt><dd>{registration.registration_code}</dd></div>
                  <div><dt>Submitted</dt><dd>{dateOnly(registration.created_at)}</dd></div>
                </dl>
              </section>

              <section className={styles.panel} aria-labelledby="payment-title">
                <p className={styles.eyebrow}>PAYMENT</p>
                <h2 id="payment-title">Payment summary</h2>
                <strong className={styles.amount}>₱{Number(registration.amount_paid || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                <dl className={styles.summaryList}>
                  <div><dt>Registration fee</dt><dd>₱{Number(registration.amount_paid || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>
                  <div><dt>Payment method</dt><dd>{paymentMethodLabel(registration.payment_method)}</dd></div>
                  <div><dt>Payment status</dt><dd>{paymentStatusLabel(registration.payment_status)}</dd></div>
                  {registration.payment_sender_name ? <div><dt>GCash sender</dt><dd>{registration.payment_sender_name}</dd></div> : null}
                  {registration.payment_phone_number ? <div><dt>Payment phone</dt><dd>{registration.payment_phone_number}</dd></div> : null}
                  {registration.reference_number ? <div><dt>Reference number</dt><dd>{registration.reference_number}</dd></div> : null}
                </dl>
                {registration.rejection_reason ? (
                  <div className={styles.rejection}><strong>Payment review note</strong><p>{registration.rejection_reason}</p></div>
                ) : null}
                {registration.status === "registered" && registration.payment_status !== "paid" ? (
                  <Link href={"/event-payment/" + encodeURIComponent(registration.registration_code)} className={styles.primaryLink}>View payment instructions</Link>
                ) : null}
              </section>
            </aside>
          </div>

          <section className={styles.ticketSection} id="ticket" aria-labelledby="ticket-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>YOUR ENTRY PASS</p>
                <h2 id="ticket-title">Event ticket</h2>
              </div>
              <span className={styles.ticketHint}>Keep your registration code available on event day</span>
            </div>
            <EventTicketCard registration={registration} />
          </section>

          <div className={styles.bottomActions}>
            <Link href="/profile?tab=events" className={styles.secondaryLink}>Back to My Events</Link>
            {event?.slug ? <Link href={"/events/" + encodeURIComponent(event.slug)} className={styles.secondaryLink}>View public event page</Link> : null}
            <Link href="#ticket" className={styles.primaryLink}>Go to ticket</Link>
          </div>
        </div>
      </main>
      <CustomerFooter />
    </>
  );
}
