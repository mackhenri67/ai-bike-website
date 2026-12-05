import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { getMyEventRegistrationById, listEventAnnouncements } from "@/lib/data/customer/events";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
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
  const ticketHref = "/profile?tab=events&ticket=" + encodeURIComponent(registration.registration_code);
  const amount = Number(registration.amount_paid || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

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
              This event has been marked as cancelled by management. Please check your account notifications for further information.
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
                  {event?.end_date ? <Detail label="End date and time" value={dateTime(event.end_date)} /> : null}
                  <Detail label="Organizer" value={event?.organizer} />
                  {event?.capacity ? <Detail label="Event capacity" value={event.capacity.toLocaleString("en-PH")} /> : null}
                </dl>
              </section>

              <section className={styles.panel} aria-labelledby="registration-title">
                <div className={styles.sectionHeading}>
                  <div>
                    <p className={styles.eyebrow}>YOUR SIGN-UP INFORMATION</p>
                    <h2 id="registration-title">Participant &amp; registration</h2>
                  </div>
                  <span className={isCancelled ? styles.cancelledPill : registration.payment_status === "paid" ? styles.paidPill : styles.pendingPill}>
                    {status}
                  </span>
                </div>
                <dl className={styles.detailGrid}>
                  <Detail label="Registered rider" value={registration.rider_name} />
                  <Detail label="Registration category" value={registration.category || "Not recorded"} />
                  <Detail label="Customer name" value={registration.customer_name} />
                  <Detail label="Plate number" value={registration.plate_number || "Not provided"} />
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
                    <p className={styles.sectionDescription}>Important updates from LNR Cycle Center will appear here.</p>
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
              </section>
            </div>

            <aside className={styles.sideColumn}>
              <section className={styles.panel} aria-labelledby="payment-title">
                <p className={styles.eyebrow}>PAYMENT</p>
                <h2 id="payment-title">Payment summary</h2>
                <strong className={styles.amount}>₱{amount}</strong>
                <span className={styles.amountCaption}>Registration fee</span>
                <dl className={styles.summaryList}>
                  <div><dt>Payment method</dt><dd>{paymentMethodLabel(registration.payment_method)}</dd></div>
                  <div><dt>Payment status</dt><dd>{paymentStatusLabel(registration.payment_status)}</dd></div>
                  {registration.payment_sender_name ? <div><dt>GCash sender</dt><dd>{registration.payment_sender_name}</dd></div> : null}
                  {registration.payment_phone_number ? <div><dt>Payment phone</dt><dd>{registration.payment_phone_number}</dd></div> : null}
                  {registration.reference_number ? <div><dt>Reference number</dt><dd>{registration.reference_number}</dd></div> : null}
                  {registration.reviewed_at ? <div><dt>Last reviewed</dt><dd>{dateOnly(registration.reviewed_at)}</dd></div> : null}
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

          <section className={styles.ticketSection} aria-labelledby="ticket-title">
            <div className={styles.ticketHeading}>
              <div>
                <p className={styles.eyebrow}>YOUR ENTRY PASS</p>
                <h2 id="ticket-title">E-ticket</h2>
              </div>
              <span className={styles.ticketStatus}>{isCancelled ? "Cancelled" : registration.payment_status === "paid" ? "Confirmed" : "Payment pending"}</span>
            </div>
            <div className={styles.ticketPreview}>
              <div className={styles.ticketMark} aria-hidden="true">LNR</div>
              <div className={styles.ticketCopy}>
                <strong>{event?.title ?? "Event registration"}</strong>
                <span>{registration.rider_name} · {registration.registration_code}</span>
                <small>{dateTime(event?.event_date)} · {event?.location ?? "Venue to be announced"}</small>
              </div>
              <Link href={ticketHref} className={styles.ticketButton}>View E-Ticket</Link>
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
