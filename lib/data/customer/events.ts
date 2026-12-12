import "server-only";
import { getUser } from "@/lib/supabase/server";
import { paymentProofUrl } from "@/lib/storage/proofs";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import type { EventAnnouncementRow, EventRegistrationRow, EventRow, QueryResult } from "@/lib/data/types";
import { missingServiceRoleMessage, toFriendlyDbError } from "@/lib/data/admin/errors";
import { EVENT_REGISTRATION_CLOSED_MESSAGE, isEventRegistrationOpen } from "@/lib/event-registration-window";

const EVENT_SELECT = `id, event_code, slug, title, category, description, event_date, end_date, location, banner_image_url, price, registration_categories, early_bird_enabled, early_bird_registration_limit, early_bird_deadline, early_bird_registrations_used, capacity, slots_booked, organizer, status, created_at, updated_at`;
const REGISTRATION_SELECT = `id, registration_code, event_id, customer_id, customer_name, customer_email, customer_phone, rider_name, plate_number, emergency_contact, emergency_contact_name, emergency_contact_phone, category, amount_paid, payment_method, payment_status, status, proof_screenshot_url, reference_number, payment_sender_name, payment_phone_number, rejection_reason, reviewed_at, reviewed_by, created_at, updated_at, event:events(${EVENT_SELECT})`;

export async function listPublishedEvents(upcomingOnly = false): Promise<QueryResult<EventRow[]>> {
  const supabase = await createClient(); if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase.from("events").select(EVENT_SELECT).eq("status", "published").order("event_date", { ascending: true });
  if (error) return { data: null, error: toFriendlyDbError(error) };
  const now = Date.now();
  return { data: ((data as EventRow[]) ?? []).filter((event) => !upcomingOnly || isEventRegistrationOpen(event, now)), error: null };
}
export async function searchPublishedEvents(query: string): Promise<QueryResult<EventRow[]>> {
  const term = query.trim().slice(0, 100);
  if (!term) return { data: [], error: null };
  const supabase = await createClient();
  if (!supabase) return { data: null, error: null };
  const escapedTerm = term.replace(/[\\%_]/g, (character) => "\\" + character);
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("status", "published")
    .ilike("title", `%${escapedTerm}%`)
    .order("event_date", { ascending: true })
    .limit(60);
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: (data as EventRow[]) ?? [], error: null };
}

export async function getPublishedEventBySlug(slug: string): Promise<QueryResult<EventRow | null>> {
  const supabase = await createClient(); if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase.from("events").select(EVENT_SELECT).eq("slug", slug).eq("status", "published").maybeSingle();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: (data as EventRow) ?? null, error: null };
}
export async function getOwnRegistrationForEvent(eventId: string, customerId: string): Promise<QueryResult<EventRegistrationRow | null>> {
  const supabase = await createClient(); if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase.from("event_registrations").select(REGISTRATION_SELECT).eq("event_id", eventId).eq("customer_id", customerId).eq("status", "registered").maybeSingle();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: data ? await signedRegistration(data as unknown as EventRegistrationRow) : null, error: null };
}
export async function getEventRegistrationByCode(code: string): Promise<QueryResult<EventRegistrationRow | null>> {
  const supabase = await createClient(); if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase.from("event_registrations").select(REGISTRATION_SELECT).eq("registration_code", code).maybeSingle();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: data ? await signedRegistration(data as unknown as EventRegistrationRow) : null, error: null };
}
export async function listMyEventRegistrations(customerId: string): Promise<QueryResult<EventRegistrationRow[]>> {
  const supabase = await createClient(); if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase.from("event_registrations").select(REGISTRATION_SELECT).eq("customer_id", customerId).order("created_at", { ascending: false });
  if (error) return { data: null, error: toFriendlyDbError(error) };

  // Attendance is written by the authenticated admin QR check-in flow. Load it
  // with the service-role client after the customer-scoped query has identified
  // exactly which registrations belong to this customer.
  const registrations = await Promise.all(((data as unknown as EventRegistrationRow[]) ?? []).map(signedRegistration));
  const admin = getAdminClient();
  const attendanceById = new Map<string, { attendance_status: EventRegistrationRow["attendance_status"]; completed_at: string | null; completed_by: string | null }>();
  const refundPendingIds = new Set<string>();
  if (admin && registrations.length) {
    const refundRows = await admin.from("event_gcash_refund_details")
      .select("registration_id,refund_receipt_path")
      .in("registration_id", registrations.map((registration) => registration.id));
    const eligibleRefundIds = new Set(registrations.filter((registration) =>
      !["rejected", "failed", "refunded"].includes(String(registration.payment_status).toLowerCase())
    ).map((registration) => registration.id));
    if (!refundRows.error) for (const row of refundRows.data ?? []) {
      if (!row.refund_receipt_path && eligibleRefundIds.has(row.registration_id)) refundPendingIds.add(row.registration_id);
    }
    const { data: attendanceRows, error: attendanceError } = await admin
      .from("event_registrations")
      .select("id,attendance_status,completed_at,completed_by")
      .in("id", registrations.map((registration) => registration.id));
    if (!attendanceError) {
      for (const row of attendanceRows ?? []) {
        attendanceById.set(row.id, {
          attendance_status: row.attendance_status,
          completed_at: row.completed_at,
          completed_by: row.completed_by,
        });
      }
    }
  }

  return {
    data: registrations.map((registration) => {
      const attendance = attendanceById.get(registration.id);
      return {
        ...registration,
        attendance_status: attendance?.attendance_status ?? "not_checked_in",
        completed_at: attendance?.completed_at ?? null,
        completed_by: attendance?.completed_by ?? null,
        gcash_refund_pending: refundPendingIds.has(registration.id),
      };
    }),
    error: null,
  };
}


export async function getMyEventRegistrationById(
  registrationId: string,
  customerId: string,
): Promise<QueryResult<EventRegistrationRow | null>> {
  const supabase = await createClient();
  if (!supabase) return { data: null, error: null };
  const { data, error } = await supabase
    .from("event_registrations")
    .select(REGISTRATION_SELECT)
    .eq("id", registrationId)
    .eq("customer_id", customerId)
    .maybeSingle();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  if (!data) return { data: null, error: null };
  const registration = await signedRegistration(data as unknown as EventRegistrationRow);
  const admin = getAdminClient();
  if (admin) {
    const refund = await admin.from("event_gcash_refund_details")
      .select("refund_receipt_path").eq("registration_id", registration.id).maybeSingle();
    registration.gcash_refund_pending = !refund.error && Boolean(refund.data) && !refund.data.refund_receipt_path &&
      !["rejected", "failed", "refunded"].includes(String(registration.payment_status).toLowerCase());
    const attendance = await admin.from("event_registrations")
      .select("attendance_status,completed_at,completed_by")
      .eq("id", registration.id)
      .maybeSingle();
    if (!attendance.error && attendance.data) {
      registration.attendance_status = attendance.data.attendance_status;
      registration.completed_at = attendance.data.completed_at;
      registration.completed_by = attendance.data.completed_by;
    }
  }
  return { data: { attendance_status: "not_checked_in", completed_at: null, completed_by: null, ...registration }, error: null };
}

export async function listEventAnnouncements(
  eventIds: string[],
  customerId: string,
): Promise<QueryResult<EventAnnouncementRow[]>> {
  const uniqueIds = [...new Set(eventIds.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ))];
  if (!uniqueIds.length || !customerId) return { data: [], error: null };
  const admin = getAdminClient();
  if (!admin) return { data: [], error: null };

  // Always authorize announcements against an active, payment-approved ticket
  // before retrieving their contents. Cancelled/pending registrations get none.
  const { data: eligibleRegistrations, error: registrationError } = await admin
    .from("event_registrations")
    .select("event_id")
    .eq("customer_id", customerId)
    .eq("status", "registered")
    .eq("payment_status", "paid")
    .in("event_id", uniqueIds);
  if (registrationError) return { data: [], error: toFriendlyDbError(registrationError) };
  const approvedEventIds = [...new Set((eligibleRegistrations ?? []).map((row) => row.event_id))];
  if (!approvedEventIds.length) return { data: [], error: null };

  const { data, error } = await admin
    .from("event_announcements")
    .select("id,event_id,title,message,created_at")
    .in("event_id", approvedEventIds)
    .order("created_at", { ascending: false });
  if (error) return { data: [], error: toFriendlyDbError(error) };
  return { data: (data as EventAnnouncementRow[]) ?? [], error: null };
}
export const ACTIVE_EVENT_REGISTRATION_MESSAGE = "You already have an active registration for this event. Open My Events to view or cancel your ticket before signing up again.";
export type ActiveEventRegistration = { registrationCode: string; paymentStatus: string };
export async function getMyActiveEventRegistration(eventId: string): Promise<QueryResult<ActiveEventRegistration>> {
  const user = await getUser(); if (!user) return { data: null, error: "Sign in with a customer account." };
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const customer = await admin.from("customers").select("id").eq("auth_user_id", user.id).maybeSingle();
  if (customer.error) return { data: null, error: "Your event registration could not be checked. Please try again." };
  if (!customer.data) return { data: null, error: null };
  const result = await admin.from("event_registrations").select("registration_code,payment_status").eq("event_id", eventId).eq("customer_id", customer.data.id).eq("status", "registered").maybeSingle();
  if (result.error) return { data: null, error: "Your event registration could not be checked. Please try again." };
  return { data: result.data ? { registrationCode: result.data.registration_code, paymentStatus: result.data.payment_status } : null, error: null };
}
export type CreateEventRegistrationInput = {
  eventId: string; riderName: string; emergencyContactName: string; emergencyContactPhone: string; category: string;
};
export async function createEventRegistration(input: CreateEventRegistrationInput): Promise<QueryResult<{ registrationCode: string; paymentMethod: string }>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const user = await getUser(); if (!user) return { data: null, error: "Sign in with a customer account." };

  // Recheck the registration window in the trusted data layer before writing a ticket.
  // The database RPC repeats this check while holding a row lock.
  const eventResult = await admin
    .from("events")
    .select("event_date,end_date,status")
    .eq("id", input.eventId)
    .maybeSingle();
  if (eventResult.error) {
    return { data: null, error: "The event registration window could not be checked. Please try again." };
  }
  if (!eventResult.data || eventResult.data.status !== "published") {
    return { data: null, error: "This event is not available." };
  }
  if (!isEventRegistrationOpen(eventResult.data)) {
    return { data: null, error: EVENT_REGISTRATION_CLOSED_MESSAGE };
  }

  const active = await getMyActiveEventRegistration(input.eventId);
  if (active.error) return { data: null, error: active.error };
  if (active.data) return { data: null, error: ACTIVE_EVENT_REGISTRATION_MESSAGE };
  const { data, error } = await admin.rpc("lnr_register_event_with_contact_v2", {
    p_user: user.id, p_event: input.eventId, p_rider: input.riderName,
    p_emergency_name: input.emergencyContactName, p_emergency_phone: input.emergencyContactPhone,
    p_category: input.category,
  });
  return {
    data: error ? null : (data as { registrationCode: string; paymentMethod: string }),
    error: error ? (error.code === "23505" ? ACTIVE_EVENT_REGISTRATION_MESSAGE : toFriendlyDbError(error)) : null,
  };
}
export type SubmitEventPaymentInput = { registrationCode: string; senderName: string; phoneNumber: string; referenceNumber?: string | null; screenshotUrl: string };
export async function submitEventGcashPayment(input: SubmitEventPaymentInput): Promise<QueryResult<null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const user = await getUser(); if (!user) return { data: null, error: "Sign in with a customer account." };
  const { error } = await admin.rpc("lnr_submit_event_payment", {
    p_user: user.id, p_code: input.registrationCode, p_name: input.senderName, p_phone: input.phoneNumber,
    p_reference: input.referenceNumber ?? null, p_proof: input.screenshotUrl,
  });
  return { data: null, error: error ? toFriendlyDbError(error) : null };
}
async function signedRegistration(row: EventRegistrationRow): Promise<EventRegistrationRow> {
  return { ...row, proof_screenshot_url: row.proof_screenshot_url ? await paymentProofUrl(row.proof_screenshot_url) : null };
}
