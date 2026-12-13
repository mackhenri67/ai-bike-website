import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getPublishedEventBySlug } from "@/lib/data/customer/events";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import { isEventRegistrationOpen } from "@/lib/event-registration-window";
import EventQuestions from "@/components/customer/EventQuestions";
import styles from "./detail.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Event | LnR Cycle Center",
  description: "Event details and registration for LnR Cycle Center cycling events.",
};

function formatEventDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "To be announced";
  return date.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(value);
}

function isEarlyBirdActive(event: Awaited<ReturnType<typeof getPublishedEventBySlug>>["data"]): boolean {
  if (!event || !event.early_bird_enabled) return false;
  const registrationsUsed = Number(event.early_bird_registrations_used ?? event.slots_booked ?? 0);
  const belowRegistrationLimit = event.early_bird_registration_limit == null
    || registrationsUsed < event.early_bird_registration_limit;
  const beforeDeadline = !event.early_bird_deadline || Date.now() < new Date(event.early_bird_deadline).getTime();
  return belowRegistrationLimit && beforeDeadline;
}

export default async function EventDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getPublishedEventBySlug(slug);
  const event = result.data;
  if (!event) notFound();

  const user = await getUser();
  const bookedOut = event.capacity > 0 && event.slots_booked >= event.capacity;
  const registrationOpen = isEventRegistrationOpen(event);
  const registrationCategories = event.registration_categories?.length
    ? event.registration_categories
    : [{ name: "General Admission", price: Number(event.price) || 0 }];
  const earlyBirdActive = isEarlyBirdActive(event);
  const slotsRemaining = event.capacity > 0 ? Math.max(0, event.capacity - event.slots_booked) : null;
  const capacityPercent = event.capacity > 0
    ? Math.min(100, Math.max(0, event.slots_booked / event.capacity * 100))
    : 0;
  const availabilityLabel = !registrationOpen ? "Registration closed" : bookedOut ? "Fully booked" : "Registration open";

  return <>
    <CustomerHeader />
    <main className={styles.page}>
      <div className={styles.container}>
        <Link href="/events" className={styles.back}><span aria-hidden="true">←</span> All events</Link>
        <article className={styles.card}>
          <div className={styles.imageWrap}>
            {event.banner_image_url
              ? <img src={event.banner_image_url} alt={event.title} className={styles.image} />
              : <div className={styles.imageFallback}><span>LNR</span><small>CYCLE CENTER</small></div>}
            <span className={styles.category}>{event.category}</span>
            <span className={`${styles.availability} ${registrationOpen && !bookedOut ? styles.available : styles.unavailable}`}>
              <i aria-hidden="true" />{availabilityLabel}
            </span>
          </div>

          <div className={styles.detailLayout}>
            <div className={styles.eventMain}>
              <header className={styles.titleBlock}>
                <p className={styles.eyebrow}>LNR CYCLE CENTER EVENT</p>
                <h1 className={styles.title}>{event.title}</h1>
                <p className={styles.organized}>{event.organizer ? `Organized by ${event.organizer}` : "Organized by LNR Cycle Center"}</p>
              </header>

              <dl className={styles.facts}>
                <div className={styles.fact}>
                  <dt><span aria-hidden="true">◷</span> Date and time</dt>
                  <dd>{formatEventDate(event.event_date)}</dd>
                </div>
                <div className={styles.fact}>
                  <dt><span aria-hidden="true">⌖</span> Location</dt>
                  <dd>{event.location}</dd>
                </div>
                <div className={styles.fact}>
                  <dt><span aria-hidden="true">◆</span> Event category</dt>
                  <dd>{event.category}</dd>
                </div>
                <div className={styles.fact}>
                  <dt><span aria-hidden="true">◎</span> Capacity</dt>
                  <dd>{event.capacity > 0 ? `${event.slots_booked.toLocaleString("en-PH")} of ${event.capacity.toLocaleString("en-PH")} booked` : "Unlimited slots"}</dd>
                </div>
              </dl>

              {event.description ? (
                <section className={styles.descriptionSection}>
                  <h2>About this event</h2>
                  <p className={styles.description}>{event.description}</p>
                </section>
              ) : null}
            </div>

            <aside className={styles.registrationPanel} aria-labelledby="registration-title">
              <div className={styles.registrationHeader}>
                <p className={styles.eyebrow}>JOIN THE RIDE</p>
                <h2 id="registration-title">Registration</h2>
                <p>Choose the category that suits you and reserve your place.</p>
              </div>

              <div className={styles.capacitySummary}>
                <div>
                  <span>{slotsRemaining === null ? "Event capacity" : "Available slots"}</span>
                  <strong>{slotsRemaining === null ? "Unlimited" : slotsRemaining.toLocaleString("en-PH")}</strong>
                </div>
                {slotsRemaining !== null ? (
                  <>
                    <div className={styles.capacityTrack} role="progressbar" aria-label="Event slots booked" aria-valuemin={0} aria-valuemax={event.capacity} aria-valuenow={Math.min(event.capacity, event.slots_booked)}>
                      <span style={{ width: `${capacityPercent}%` }} />
                    </div>
                    <small>{event.slots_booked.toLocaleString("en-PH")} of {event.capacity.toLocaleString("en-PH")} slots booked</small>
                  </>
                ) : <small>There is no fixed slot limit for this event.</small>}
              </div>

              <section className={styles.registrationOptions} aria-labelledby="registration-options-title">
                <h3 id="registration-options-title">Registration categories</h3>
                <ul className={styles.optionsList}>
                  {registrationCategories.map((item) => {
                    const regularPrice = Number(item.price) || 0;
                    const earlyBirdPrice = item.early_bird_price == null ? null : Number(item.early_bird_price);
                    const discounted = earlyBirdActive && earlyBirdPrice !== null && Number.isFinite(earlyBirdPrice) && earlyBirdPrice < regularPrice;
                    return (
                      <li key={item.name} className={styles.option}>
                        <span className={styles.optionName}>{item.name}</span>
                        <span className={styles.optionPrice}>
                          {discounted ? (
                            <>
                              <span className={styles.originalPrice}>{formatCurrency(regularPrice)}</span>
                              <strong>{earlyBirdPrice > 0 ? formatCurrency(earlyBirdPrice) : "Free"}</strong>
                              <small className={styles.earlyBirdTag}>Early bird</small>
                            </>
                          ) : <strong>{regularPrice > 0 ? formatCurrency(regularPrice) : "Free"}</strong>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {earlyBirdActive ? (
                <p className={styles.earlyBirdNotice}>Early-bird pricing is available while slots remain under the offer limit or until the deadline passes.</p>
              ) : null}

              <div className={styles.actions}>
                {!registrationOpen
                  ? <button type="button" className={styles.soldOut} disabled>Registration closed</button>
                  : user ? (bookedOut
                    ? <button type="button" className={styles.soldOut} disabled>Fully booked</button>
                    : <Link href={`/events/${event.slug}/register`} className={styles.register}>Register now <span aria-hidden="true">→</span></Link>)
                    : <Link href={`/login?next=${encodeURIComponent(`/events/${event.slug}/register`)}`} className={styles.register}>Sign in to register <span aria-hidden="true">→</span></Link>}
              </div>
              <p className={styles.paymentNote}>Registration and payment instructions will be shown in the next step.</p>
            </aside>
          </div>
        </article>
        <EventQuestions eventId={event.id} eventSlug={event.slug} signedIn={Boolean(user)} />
      </div>
    </main>
    <CustomerFooter />
  </>;
}
