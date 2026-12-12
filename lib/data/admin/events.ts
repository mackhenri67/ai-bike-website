import "server-only";
import { paymentProofUrl } from "@/lib/storage/proofs";
import { getAdminClient } from "@/lib/supabase/admin";
import type { EventRegistrationRow, EventRow, EventRegistrationCategory, QueryResult } from "@/lib/data/types";
import { missingServiceRoleMessage, toFriendlyDbError } from "@/lib/data/admin/errors";

const EVENT_SELECT = `id, event_code, slug, title, category, description, event_date, end_date, location, banner_image_url, price, registration_categories, early_bird_enabled, early_bird_registration_limit, early_bird_deadline, early_bird_registrations_used, capacity, slots_booked, organizer, status, created_at, updated_at`;
const REGISTRATION_SELECT = `id, registration_code, event_id, customer_id, customer_name, customer_email, customer_phone, rider_name, plate_number, emergency_contact, emergency_contact_name, emergency_contact_phone, category, amount_paid, payment_method, payment_status, status, proof_screenshot_url, reference_number, payment_sender_name, payment_phone_number, rejection_reason, reviewed_at, reviewed_by, created_at, updated_at, event:events(id, slug, title, category, event_date, location, banner_image_url, status)`;

export async function listAdminEvents(): Promise<QueryResult<EventRow[]>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { data, error } = await admin.from("events").select(EVENT_SELECT).order("event_date", { ascending: true });
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: (data as EventRow[]) ?? [], error: null };
}
export async function getAdminEvent(id: string): Promise<QueryResult<EventRow | null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { data, error } = await admin.from("events").select(EVENT_SELECT).eq("id", id).maybeSingle();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: (data as EventRow) ?? null, error: null };
}
export type UpsertEventInput = {
  id?: string | null; eventCode?: string | null; slug: string; title: string; category: string; description: string | null;
  eventDate: string; endDate: string | null; location: string; bannerImageUrl: string | null; price: number;
  registrationCategories: EventRegistrationCategory[]; earlyBirdEnabled?: boolean; earlyBirdRegistrationLimit?: number | null; earlyBirdDeadline?: string | null; capacity: number; organizer: string | null; status: EventRow["status"];
};
function makeEventCode(): string { return `EVT-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`; }
export async function upsertEvent(input: UpsertEventInput): Promise<QueryResult<EventRow>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const isUpdate = Boolean(input.id); let eventCode = input.eventCode ?? null;
  if (!eventCode) {
    for (let attempt = 0; attempt < 3 && !eventCode; attempt++) {
      const candidate = makeEventCode();
      const { data: clash } = await admin.from("events").select("id").eq("event_code", candidate).maybeSingle();
      if (!clash) eventCode = candidate;
    }
  }
  if (!eventCode) eventCode = makeEventCode();
  const payload = {
    event_code: eventCode, slug: input.slug, title: input.title, category: input.category,
    description: input.description, event_date: input.eventDate, end_date: input.endDate, location: input.location,
    banner_image_url: input.bannerImageUrl, price: input.price, registration_categories: input.registrationCategories,
    early_bird_enabled: input.earlyBirdEnabled ?? false,
    early_bird_registration_limit: input.earlyBirdRegistrationLimit ?? null,
    early_bird_deadline: input.earlyBirdDeadline ?? null,
    capacity: input.capacity, organizer: input.organizer, status: input.status,
  };
  const result = isUpdate
    ? await admin.from("events").update(payload).eq("id", input.id as string).select().single()
    : await admin.from("events").insert(payload).select().single();
  if (result.error) return { data: null, error: toFriendlyDbError(result.error) };
  return { data: result.data as EventRow, error: null };
}
export async function updateEventStatus(id: string, status: EventRow["status"]): Promise<QueryResult<EventRow | null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { data, error } = await admin.from("events").update({ status }).eq("id", id).select().single();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: (data as EventRow) ?? null, error: null };
}
export async function deleteEvent(id: string): Promise<QueryResult<null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { error } = await admin.from("events").delete().eq("id", id);
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: null, error: null };
}
export async function listAllRegistrations(): Promise<QueryResult<EventRegistrationRow[]>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { data, error } = await admin.from("event_registrations").select(REGISTRATION_SELECT).order("created_at", { ascending: false });
  if (error) return { data: null, error: toFriendlyDbError(error) };
  const rows = (data as unknown as EventRegistrationRow[]) ?? [];
  const attendanceResult = rows.length
    ? await admin.from("event_registrations").select("id,attendance_status,completed_at,completed_by").in("id", rows.map((row) => row.id))
    : { data: [], error: null };
  const attendanceById = new Map((attendanceResult.data ?? []).map((row) => [row.id, row]));
  const refundRows = rows.length
    ? await admin.from("event_gcash_refund_details").select("registration_id,refund_receipt_path,submitted_at").in("registration_id", rows.map((row) => row.id))
    : { data: [], error: null };
  const refundById = new Map((refundRows.data ?? []).map((row) => [row.registration_id, row]));
  return {
    data: await Promise.all(rows.map(async (row) => {
      const attendance = attendanceById.get(row.id);
      const refund = refundById.get(row.id);
      const refundPending = Boolean(refund && !refund.refund_receipt_path) &&
        !["rejected", "failed", "refunded"].includes(String(row.payment_status).toLowerCase());
      return {
        ...await signedRegistration(row),
        attendance_status: attendance?.attendance_status ?? "not_checked_in",
        completed_at: attendance?.completed_at ?? null,
        completed_by: attendance?.completed_by ?? null,
        gcash_refund_pending: refundPending,
        gcash_refund_submitted_at: refundPending ? refund?.submitted_at ?? null : null,
        gcash_refund_queue_error: Boolean(refundRows.error),
      };
    })),
    error: null,
  };
}
/** Active event registrations needing payment review or GCash refund settlement. */
export async function listNewEventRegistrationIds(): Promise<QueryResult<string[]>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const [registrations, refunds] = await Promise.all([
    admin.from("event_registrations").select("id").eq("status", "registered").neq("attendance_status", "completed"),
    admin.from("event_gcash_refund_details").select("registration_id").is("refund_receipt_path", null),
  ]);
  if (registrations.error) return { data: null, error: toFriendlyDbError(registrations.error) };
  const refundIdSet = new Set<string>((refunds.data ?? []).map((row) => row.registration_id as string));
  const ids = new Set<string>((registrations.data ?? [])
    .map((row) => row.id as string)
    .filter((id) => !refundIdSet.has(id))
    .map((id) => "signup:" + id));
  if (!refunds.error) {
    const refundIds = [...refundIdSet];
    if (refundIds.length) {
      const eligible = await admin.from("event_registrations").select("id")
        .in("id", refundIds).in("status", ["registered", "cancelled"]).in("payment_status", ["pending", "paid"]);
      for (const row of eligible.data ?? []) ids.add("refund:" + String(row.id));
    }
  }
  return { data: [...ids], error: null };
}

export async function getRegistrationByCode(code: string): Promise<QueryResult<EventRegistrationRow | null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { data, error } = await admin.from("event_registrations").select(REGISTRATION_SELECT).eq("registration_code", code).maybeSingle();
  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: data ? await signedRegistration(data as unknown as EventRegistrationRow) : null, error: null };
}
export async function reviewRegistrationPayment(input: { registrationId: string; decision: "paid" | "rejected"; reviewerId: string; reason?: string | null }): Promise<QueryResult<null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  const { error } = await admin.rpc("lnr_review_event_payment", { p_registration: input.registrationId, p_decision: input.decision, p_admin: input.reviewerId, p_reason: input.reason ?? null });
  return { data: null, error: error ? toFriendlyDbError(error) : null };
}
export async function updateRegistrationStatus(registrationId: string, status: EventRegistrationRow["status"], adminId: string): Promise<QueryResult<null>> {
  const admin = getAdminClient(); if (!admin) return { data: null, error: missingServiceRoleMessage() };
  if (status === "cancelled") {
    const { data: registration, error: lookupError } = await admin
      .from("event_registrations")
      .select("status,attendance_status,payment_status,payment_method")
      .eq("id", registrationId)
      .maybeSingle();
    if (lookupError) return { data: null, error: toFriendlyDbError(lookupError) };
    if (!registration) return { data: null, error: "The event registration could not be found." };
    if (registration.attendance_status === "completed") {
      return { data: null, error: "This registration is already completed and can no longer be cancelled." };
    }
    if (registration.status === "cancelled") {
      return { data: null, error: "This event registration is already cancelled." };
    }
    if (registration.payment_method === "gcash") {
      const { data: refund, error: refundError } = await admin.from("event_gcash_refund_details")
        .select("id,refund_receipt_path").eq("registration_id", registrationId).maybeSingle();
      if (refundError) return { data: null, error: toFriendlyDbError(refundError) };
      if (refund && !refund.refund_receipt_path && ["pending", "paid"].includes(String(registration.payment_status).toLowerCase())) {
        return { data: null, error: "This registration has a pending GCash refund request. Complete the transfer and upload its receipt before marking the registration Cancelled." };
      }
    }
  }
  const { error } = await admin.rpc("lnr_set_registration_status", { p_registration: registrationId, p_status: status, p_admin: adminId });
  return { data: null, error: error ? toFriendlyDbError(error) : null };
}
async function signedRegistration(row: EventRegistrationRow): Promise<EventRegistrationRow> {
  return { ...row, proof_screenshot_url: row.proof_screenshot_url ? await paymentProofUrl(row.proof_screenshot_url) : null };
}
