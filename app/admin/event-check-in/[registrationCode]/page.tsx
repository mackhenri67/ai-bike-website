import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { isAdmin, isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";
import { HEADER_LOGO_SRC } from "@/components/customer/data";
import EventCheckInClient from "./check-in-client";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Event Ticket Check-in | LNR Cycle Center" };

function BrandHeader() {
  return (
    <div className={styles.brand}>
      <Image
        src={HEADER_LOGO_SRC}
        alt="LNR Cycle Center"
        width={56}
        height={64}
        className={styles.brandLogo}
        priority
      />
      <div className={styles.brandText}>
        <strong>LNR CYCLE CENTER</strong>
        <span>EVENT CHECK-IN</span>
      </div>
    </div>
  );
}

export default async function EventCheckInPage({
  params,
}: {
  params: Promise<{ registrationCode: string }>;
}) {
  const { registrationCode } = await params;
  const pathname = `/admin/event-check-in/${encodeURIComponent(registrationCode)}`;
  const user = await getAdminUser();
  if (!user || (!isAdmin(user) && !isStaff(user))) {
    redirect(`/admin/login?next=${encodeURIComponent(pathname)}`);
  }

  const admin = getAdminClient();
  if (!admin) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <BrandHeader />
          <p className={styles.eyebrow}>CHECK-IN SERVICE</p>
          <h1 className={styles.title}>Check-in unavailable</h1>
          <p className={styles.ticketError}>
            The event service is temporarily unavailable. Please try again.
          </p>
        </section>
      </main>
    );
  }

  const { data: registration, error } = await admin
    .from("event_registrations")
    .select("registration_code,rider_name,event_id")
    .eq("registration_code", registrationCode)
    .maybeSingle();

  if (error || !registration) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <BrandHeader />
          <p className={styles.eyebrow}>TICKET LOOKUP</p>
          <h1 className={styles.title}>Ticket not found</h1>
          <p className={styles.ticketError}>
            This QR code does not match an event registration. Check that you scanned the correct ticket.
          </p>
        </section>
      </main>
    );
  }

  const { data: event } = await admin
    .from("events")
    .select("title")
    .eq("id", registration.event_id)
    .maybeSingle();

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <BrandHeader />
        <p className={styles.eyebrow}>REGISTRATION VERIFIED</p>
        <h1 className={styles.title}>{event?.title ?? "Event entry"}</h1>
        <p className={styles.participant}>
          Participant: <strong>{registration.rider_name}</strong>
        </p>
        <span className={styles.code}>{registration.registration_code}</span>
        <EventCheckInClient registrationCode={registrationCode} />
        <p className={styles.help}>
          This page is restricted to authenticated LNR administrators. Keep the browser open until the check-in result appears.
        </p>
      </section>
    </main>
  );
}
