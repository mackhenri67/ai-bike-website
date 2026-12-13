import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { getMyEventRegistrationById, listEventAnnouncements } from "@/lib/data/customer/events";
import { canViewEventAnnouncements } from "@/lib/account-orders";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import EventTicketDialog from "@/components/customer/EventTicketDialog";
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
  const canShowAnnouncements = canViewEventAnnouncements(registration, Date.now());
  const announcementsResult = canShowAnnouncements
    ? await listEventAnnouncements([registration.event_id], customer.id)
    : { data: [], error: null };
  const announcements = announcementsResult.data ?? [];
  const status = registration.gcash_refund_pending ? "GCash refund in progress" : statusLabel(registration.status, registration.payment_status);
  const isCancelled = registration.status === "cancelled" && registration.gcash_refund_pending !== true;
  const isEventCancelled = event?.status === "cancelled";
  const isPaid = registration.payment_status === "paid";
  const amount = Number(registration.amount_paid || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const headingStatus = registration.gcash_refund_pending ? "GCash refund in progress" : isEventCancelled ? "Event cancelled" : status;
  const isPaymentRejected = registration.payment_status === "rejected" || registration.payment_status === "failed";
  const isRefunded = registration.payment_status === "refunded";
  const hasGcashPaymentSubmission = registration.payment_method === "gcash"
    && Number(registration.amount_paid) > 0
    && (isPaid || isRefunded || (registration.payment_status === "pending" && Boolean(registration.proof_screenshot_url)));
  const canShowGcashRefundDetails = !isEventCancelled
    && hasGcashPaymentSubmission
    && (isCancelled || registration.gcash_refund_pending === true);
  const statusStyle = registration.gcash_refund_pending
    ? styles.pendingPill
    : isCancelled || isEventCancelled
      ? styles.cancelledPill
      : isPaymentRejected
        ? styles.rejectedPill
      : isRefunded
        ? styles.refundedPill
        : isPaid
          ? styles.confirmedPill
          : styles.pendingPill;
  const paymentStatusStyle = isPaymentRejected
    ? styles.paymentProblem
    : isRefunded
      ? styles.paymentRefunded
      : isPaid && !isCancelled
        ? styles.paymentPaid
        : styles.paymentPending;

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
              <p className={styles.eyebrow}>YOUR REGISTRATION</p>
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
                {event?.description ? <p className={styles.eventBannerDescription}>{event.description}</p> : null}
                <p className={styles.eventBannerLocation}>{event?.location ?? "Venue to be announced"}</p>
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
              {event?.organizer ? (
                <div className={styles.eventFact}>
                  <span className={styles.factLabel}>ORGANIZER</span>
                  <strong>{event.organizer}</strong>
                </div>
              ) : null}
              {event?.capacity ? (
                <div className={styles.eventFact}>
                  <span className={styles.factLabel}>EVENT CAPACITY</span>
                  <strong>{event.capacity.toLocaleString("en-PH")}</strong>
                </div>
              ) : null}
            </div>
          </section>

          <section className={`${styles.panel} ${styles.announcementPanel}`} aria-labelledby="updates-title">
            <div className={styles.announcementPanelHeading}>
              <h2 id="updates-title">Event Announcements</h2>
              {canShowAnnouncements && announcements.length ? <span className={styles.count}>{announcements.length}</span> : null}
            </div>
            {canShowAnnouncements && announcementsResult.error ? (
              <p className={styles.muted}>Event announcements could not be loaded right now.</p>
            ) : canShowAnnouncements && announcements.length ? (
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
            ) : !canShowAnnouncements ? (
              <div className={styles.emptyAnnouncementState}>
                <span className={styles.announcementIcon} aria-hidden="true">i</span>
                <div>
                  <strong>Announcements appear after confirmation</strong>
                  <p>Once your registration payment is confirmed, event updates will show here.</p>
                </div>
              </div>
            ) : (
              <div className={styles.emptyAnnouncementState}>
                <span className={styles.announcementIcon} aria-hidden="true">✓</span>
                <div>
                  <strong>You're all caught up</strong>
                  <p>There are no new announcements for this event.</p>
                </div>
              </div>
            )}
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
                  {headingStatus}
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
              {registration.gcash_refund_pending ? (
                <section className={styles.nextStepPanel} aria-label="GCash refund status">
                  <p className={styles.eyebrow}>TICKET TEMPORARILY ON HOLD</p>
                  <h2>GCash refund in progress</h2>
                  <p>Your event registration remains in Refunds while LNR verifies the payment and processes the transfer. The ticket will remain unavailable until this request is settled. Use the GCash Refund Details button below to review your submitted account.</p>
                  {canShowGcashRefundDetails ? (
                    <CustomerGcashRefundDetails type="event" resourceId={registration.id} reference={registration.registration_code} />
                  ) : null}
                </section>
              ) : (isCancelled || isEventCancelled) ? (
                <section className={styles.nextStepPanel} aria-labelledby="cancelled-event-title">
                  <p className={styles.eyebrow}>{isEventCancelled ? "EVENT CANCELLED" : "REGISTRATION CANCELLED"}</p>
                  <h2 id="cancelled-event-title">{isEventCancelled ? "This event will no longer take place" : "Your event registration was cancelled"}</h2>
                  <p>
                    {isEventCancelled
                      ? "This event has been cancelled by LNR Cycle Center, so your entry pass is no longer valid. If you submitted a GCash payment, contact LNR Cycle Center through Messages for information about any applicable refund."
                      : canShowGcashRefundDetails
                        ? "Your entry pass is no longer valid because this registration was cancelled. If you paid through GCash, use the GCash Refund Details button below to provide or review the account for your refund."
                        : "Your entry pass is no longer valid because this registration was cancelled. If you paid through GCash, contact LNR Cycle Center through Messages for information about any applicable refund."}
                  </p>
                  {canShowGcashRefundDetails ? (
                    <CustomerGcashRefundDetails type="event" resourceId={registration.id} reference={registration.registration_code} />
                  ) : null}
                </section>
              ) : (
                <section className={styles.nextStepPanel} aria-labelledby="entry-pass-title">
                  <p className={styles.eyebrow}>ON EVENT DAY</p>
                  <h2 id="entry-pass-title">Your event entry pass</h2>
                  <p>Have your ticket ready at check-in. The QR code lets event staff verify your registration quickly.</p>
                  <EventTicketDialog registration={registration} />
                </section>
              )}

              <section className={styles.paymentPanel} aria-labelledby="payment-title">
                <p className={styles.eyebrow}>PAYMENT SUMMARY</p>
                <h2 id="payment-title">Registration fee</h2>
                <strong className={styles.grandTotal}>₱{amount}</strong>
                <span className={styles.totalCaption}>Total paid / due</span>

                <div className={styles.paymentStatusRow}>
                  <span>Payment status</span>
                  <strong className={paymentStatusStyle}>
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

                {registration.status === "registered"
                  && !isEventCancelled
                  && registration.payment_status !== "paid"
                  && (!registration.proof_screenshot_url || isPaymentRejected) ? (
                  <Link href={"/event-payment/" + encodeURIComponent(registration.registration_code)} className={styles.primaryLink}>
                    View payment instructions
                  </Link>
                ) : null}
              </section>
            </aside>
          </div>



        </div>
      </main>
      <CustomerFooter />
    </>
  );
}
