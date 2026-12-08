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
import CustomerGcashRefundDetails from "@/components/customer/GcashRefundDetails";
import styles from "../event-details-layout.module.css";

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
                <p className={styles.eyebrow}>MY EVENTS</p>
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
  const headingStatus = isEventCancelled ? "Event cancelled" : status;
  const statusStyle = isCancelled || isEventCancelled
    ? styles.cancelledPill
    : isPaid
      ? styles.confirmedPill
      : styles.pendingPill;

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
              <p className={styles.eyebrow}>YOUR ACCOUNT</p>
              <h1>Event Details</h1>
              <p className={styles.headingMeta}>
                Registration code <strong>{registration.registration_code}</strong>
                <span aria-hidden="true">·</span>
                Registered {dateOnly(registration.created_at)}
              </p>
            </div>
            <span className={[styles.statusPill, statusStyle].join(" ")}>
              <span className={styles.statusDot} aria-hidden="true" />
              {headingStatus}
            </span>
          </header>

          {isEventCancelled ? (
            <div className={styles.alert} role="status">
              This event has been marked as cancelled by management. Please check your account notifications for further information.
            </div>
          ) : null}

          <section className={styles.eventOverview} aria-labelledby="event-title">
            <div className={styles.eventBanner}>
              {event?.banner_image_url ? <img src={event.banner_image_url} alt="" /> : null}
              <div className={styles.eventBannerShade} />
              <div className={styles.eventBannerContent}>
                <div className={styles.bannerTags}>
                  {event?.category ? <span className={styles.categoryTag}>{event.category}</span> : null}
                  <span className={styles.bannerRegistration}>REGISTERED EVENT</span>
                </div>
                <h2 id="event-title">{event?.title ?? "Event details"}</h2>
                <p>{event?.location ?? "Venue to be announced"}</p>
              </div>
            </div>

            <div className={styles.eventFacts}>
              <div className={styles.eventFact}>
                <span className={styles.factLabel}>EVENT DATE &amp; TIME</span>
                <strong>{dateTime(event?.event_date)}</strong>
              </div>
              <div className={styles.eventFact}>
                <span className={styles.factLabel}>VENUE</span>
                <strong>{event?.location ?? "To be announced"}</strong>
              </div>
              {event?.end_date ? (
                <div className={styles.eventFact}>
                  <span className={styles.factLabel}>END DATE &amp; TIME</span>
                  <strong>{dateTime(event.end_date)}</strong>
                </div>
              ) : null}
            </div>

            <div className={styles.eventDescription}>
              <div className={styles.descriptionHeading}>
                <p className={styles.eyebrow}>ABOUT THIS EVENT</p>
                <h3>Event overview</h3>
              </div>
              {event?.description ? (
                <p className={styles.description}>{event.description}</p>
              ) : (
                <p className={styles.muted}>No additional event description has been provided.</p>
              )}
              <dl className={styles.eventExtraFacts}>
                <Detail label="Organizer" value={event?.organizer} />
                {event?.capacity ? <Detail label="Event capacity" value={event.capacity.toLocaleString("en-PH")} /> : null}
              </dl>
            </div>
          </section>

          <div className={styles.contentGrid}>
            <section className={styles.panel} aria-labelledby="registration-title">
              <div className={styles.sectionHeading}>
                <div>
                  <p className={styles.eyebrow}>YOUR SIGN-UP INFORMATION</p>
                  <h2 id="registration-title">Participant details</h2>
                  <p className={styles.sectionDescription}>Review the details submitted with your registration.</p>
                </div>
                <span className={[styles.statusPill, statusStyle].join(" ")}>
                  {isCancelled ? "Cancelled" : isPaid ? "Confirmed" : "Pending"}
                </span>
              </div>

              <div className={styles.detailGroup}>
                <h3>Rider information</h3>
                <dl className={styles.detailGrid}>
                  <Detail label="Registered rider" value={registration.rider_name} />
                  <Detail label="Registration category" value={registration.category || "Not recorded"} />
                  <Detail label="Plate number" value={registration.plate_number || "Not provided"} />
                  <Detail label="Registration code" value={registration.registration_code} />
                </dl>
              </div>

              <div className={styles.detailGroup}>
                <h3>Contact information</h3>
                <dl className={styles.detailGrid}>
                  <Detail label="Customer name" value={registration.customer_name} />
                  <Detail label="Email address" value={registration.customer_email || "Not provided"} />
                  <Detail label="Phone number" value={registration.customer_phone || "Not provided"} />
                </dl>
              </div>

              <div className={styles.detailGroup}>
                <h3>Emergency contact</h3>
                <dl className={styles.detailGrid}>
                  <Detail label="Contact name" value={registration.emergency_contact_name || registration.emergency_contact || "Not provided"} />
                  <Detail label="Contact number" value={registration.emergency_contact_phone || "Not provided"} />
                </dl>
              </div>
            </section>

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

                {registration.status === "cancelled" && registration.payment_method === "gcash" && Number(registration.amount_paid) > 0 && (registration.payment_status === "paid" || registration.payment_status === "refunded") ? (
                  <CustomerGcashRefundDetails
                    type="event"
                    resourceId={registration.id}
                    reference={registration.registration_code}
                  />
                ) : null}

                {registration.status === "registered" && registration.payment_status !== "paid" ? (
                  <Link href={"/event-payment/" + encodeURIComponent(registration.registration_code)} className={styles.primaryLink}>
                    View payment instructions
                  </Link>
                ) : null}
              </section>

              <section className={styles.nextStepPanel}>
                <p className={styles.eyebrow}>ON EVENT DAY</p>
                <h2>Keep your entry pass ready</h2>
                <p>Your e-ticket contains your registration code and participant details. Present it at the event booth when asked.</p>
                <a className={styles.ticketJumpLink} href="#event-ticket">View your e-ticket <span aria-hidden="true">↓</span></a>
              </section>
            </aside>
          </div>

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
              <p className={styles.reminderNote}>Check your account notifications too for time-sensitive event reminders.</p>
            </section>
          ) : null}

          <section className={styles.panel} aria-labelledby="ticket-title" id="event-ticket">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>YOUR ENTRY PASS</p>
                <h2 id="ticket-title">Event e-ticket</h2>
                <p className={styles.sectionDescription}>Keep this ready to show at the event check-in.</p>
              </div>
              <span className={styles.ticketHint}>Registration {registration.registration_code}</span>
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
