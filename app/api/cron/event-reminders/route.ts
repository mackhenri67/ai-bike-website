import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "Event reminders are unavailable." }, { status: 503 });

  const now = Date.now();
  // The daily 08:00 Manila run catches events starting in 18–42 hours.
  const from = new Date(now + 18 * 60 * 60 * 1000).toISOString();
  const until = new Date(now + 42 * 60 * 60 * 1000).toISOString();

  const { data: events, error: eventError } = await admin
    .from("events")
    .select("id,title,event_date,location")
    .eq("status", "published")
    .gte("event_date", from)
    .lt("event_date", until);
  if (eventError) return NextResponse.json({ error: "Upcoming events could not be checked." }, { status: 500 });
  if (!events?.length) return NextResponse.json({ ok: true, remindersCreated: 0 });

  const eventById = new Map(events.map((event) => [event.id, event]));
  const { data: registrations, error: registrationError } = await admin
    .from("event_registrations")
    .select("id,event_id,customer_id,registration_code")
    .in("event_id", events.map((event) => event.id))
    .eq("status", "registered")
    .eq("payment_status", "paid");
  if (registrationError) return NextResponse.json({ error: "Event participants could not be checked." }, { status: 500 });
  if (!registrations?.length) return NextResponse.json({ ok: true, remindersCreated: 0 });

  const rows = registrations.flatMap((registration) => {
    const event = eventById.get(registration.event_id);
    if (!event) return [];
    const eventTime = new Date(event.event_date).toLocaleString("en-PH", {
      timeZone: "Asia/Manila",
      dateStyle: "medium",
      timeStyle: "short",
    });
    return [{
      customer_id: registration.customer_id,
      section: "events",
      notification_type: "event_reminder_24h",
      title: `Upcoming event: ${event.title}`,
      message: `Your event is coming up in about one day. Date: ${eventTime}. Location: ${event.location}. Open My Events for your ticket and the latest announcements.`,
      href: `/profile?tab=events&ticket=${encodeURIComponent(registration.registration_code)}`,
      registration_id: registration.id,
      event_id: registration.event_id,
      dedupe_key: `event-reminder-24h:${registration.id}`,
    }];
  });

  const { data, error } = await admin
    .from("customer_notifications")
    .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
    .select("id");
  if (error) return NextResponse.json({ error: "Event reminders could not be saved." }, { status: 500 });
  return NextResponse.json({ ok: true, remindersCreated: data?.length ?? 0 });
}
