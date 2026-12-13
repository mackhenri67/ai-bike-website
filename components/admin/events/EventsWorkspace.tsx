"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { EventRow, EventRegistrationRow } from "@/lib/data/types";
import EventsManager from "./EventsManager";
import RegistrationsManager from "./RegistrationsManager";
import styles from "./EventsWorkspace.module.css";

export default function EventsWorkspace({
  events,
  registrations,
  eventError,
  signupError,
  canManageEvents = true,
  canManageRefunds = false,
}: {
  events: EventRow[];
  registrations: EventRegistrationRow[];
  eventError?: string | null;
  signupError?: string | null;
  canManageEvents?: boolean;
  canManageRefunds?: boolean;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "signups" ? "signups" : "events";
  const [visited, setVisited] = useState(tab === "signups");

  function select(value: "events" | "signups") {
    if (value === "signups") setVisited(true);
    router.replace("/admin/events" + (value === "signups" ? "?tab=signups" : ""), { scroll: false });
  }

  const published = events.filter((event) => event.status === "published").length;
  const drafts = events.filter((event) => event.status === "draft").length;
  const pendingPayments = registrations.filter((registration) =>
    registration.payment_status === "pending" && !registration.gcash_refund_pending
  ).length;
  const paidTickets = registrations.filter((registration) =>
    registration.payment_status === "paid" && !registration.gcash_refund_pending
  ).length;
  const checkedIn = registrations.filter((registration) => registration.attendance_status === "completed").length;

  const metrics = tab === "events"
    ? [
        { label: "Total events", value: events.length, note: "All event records" },
        { label: "Published", value: published, note: "Visible to customers" },
        { label: "Drafts", value: drafts, note: "Not yet published" },
        { label: "Registrations", value: registrations.length, note: "Across listed events" },
      ]
    : [
        { label: "Total signups", value: registrations.length, note: "Event registrations" },
        { label: "Awaiting verification", value: pendingPayments, note: "Payment review needed" },
        { label: "Paid tickets", value: paidTickets, note: "Eligible for check-in" },
        { label: "Checked in", value: checkedIn, note: "Attendance completed" },
      ];

  return (
    <section className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>Events</h1>
          <p className={styles.description}>Plan cycling events, manage registrations, and keep participants informed.</p>
        </div>
      </header>

      <div className={styles.overview} aria-label={tab === "events" ? "Event overview" : "Registration overview"}>
        {metrics.map((metric) => (
          <article className={styles.metricCard} key={metric.label}>
            <span>{metric.label}</span>
            <strong>{metric.value.toLocaleString("en-PH")}</strong>
            <small>{metric.note}</small>
          </article>
        ))}
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Event management">
        {(["events", "signups"] as const).map((value) => (
          <button
            key={value}
            id={value + "-tab"}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls={value + "-panel"}
            tabIndex={tab === value ? 0 : -1}
            onClick={() => select(value)}
            onKeyDown={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const next = event.key === "Home" ? "events" : event.key === "End" ? "signups" : value === "events" ? "signups" : "events";
                select(next);
                document.getElementById(next + "-tab")?.focus();
              }
            }}
          >
            <span>{value === "events" ? "Events" : "Signups"}</span>
            <small>{value === "events" ? events.length : registrations.length}</small>
          </button>
        ))}
      </div>

      <div id="events-panel" role="tabpanel" aria-labelledby="events-tab" hidden={tab !== "events"}>
        <EventsManager initialEvents={events} error={eventError} embedded canManageEvents={canManageEvents} />
      </div>
      <div id="signups-panel" role="tabpanel" aria-labelledby="signups-tab" hidden={tab !== "signups"}>
        {visited || tab === "signups"
          ? <RegistrationsManager initialRegistrations={registrations} error={signupError} canManageRefunds={canManageRefunds} />
          : null}
      </div>
    </section>
  );
}
