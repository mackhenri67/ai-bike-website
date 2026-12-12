import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { isAdminOrStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const BUCKET = "order-gcash-refunds";
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}
function originAllowed(request: Request) {
  const origin = request.headers.get("origin");
  return !(origin && origin !== new URL(request.url).origin) && request.headers.get("sec-fetch-site") !== "cross-site";
}
function ext(mime: string) { return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg"; }
async function context(request: Request, id: string) {
  if (!originAllowed(request)) throw new Error("Request not allowed.");
  if (!UUID.test(id)) throw new Error("Invalid registration reference.");
  const user = await getUser();
  if (!user) throw new Error("Please sign in to continue.");
  if (isAdminOrStaff(user)) throw new Error("Use a customer account.");
  const admin = getAdminClient();
  if (!admin) throw new Error("The shop service is unavailable.");
  const { data: customer, error: customerError } = await admin.from("customers").select("id")
    .eq("auth_user_id", user.id).eq("status", "active").maybeSingle();
  if (customerError || !customer) throw new Error("An active customer account is required.");
  const { data: registration, error } = await admin.from("event_registrations")
    .select("id,registration_code,customer_id,amount_paid,status,payment_method,payment_status,proof_screenshot_url")
    .eq("id", id).maybeSingle();
  if (error || !registration || registration.customer_id !== customer.id) throw new Error("Registration not found.");
  const paymentSubmitted = registration.payment_status === "paid" || registration.payment_status === "refunded" ||
    (registration.payment_status === "pending" && Boolean(registration.proof_screenshot_url));
  if (!["registered", "cancelled"].includes(registration.status) || registration.payment_method !== "gcash" || Number(registration.amount_paid) <= 0 || !paymentSubmitted) {
    throw new Error("GCash refund details are available only for registrations with a submitted or verified GCash payment.");
  }
  return { admin, customer, registration, user };
}
async function detailsPayload(admin: NonNullable<ReturnType<typeof getAdminClient>>, registrationId: string) {
  const { data, error } = await admin.from("event_gcash_refund_details")
    .select("gcash_name,gcash_number,gcash_qr_path,refund_receipt_path,submitted_at,receipt_uploaded_at")
    .eq("registration_id", registrationId).maybeSingle();
  if (error) throw new Error("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.");
  if (!data) return null;
  const [qr, receipt] = await Promise.all([
    data.gcash_qr_path ? admin.storage.from(BUCKET).createSignedUrl(data.gcash_qr_path, 300) : Promise.resolve({ data: null, error: null }),
    data.refund_receipt_path ? admin.storage.from(BUCKET).createSignedUrl(data.refund_receipt_path, 300) : Promise.resolve({ data: null, error: null }),
  ]);
  return {
    gcashName: data.gcash_name, gcashNumber: data.gcash_number,
    qrUrl: qr.data?.signedUrl ?? null, receiptUrl: receipt.data?.signedUrl ?? null,
    submittedAt: data.submitted_at, receiptUploadedAt: data.receipt_uploaded_at,
  };
}
export async function GET(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  try {
    const { registrationId } = await params;
    const { admin, registration } = await context(request, registrationId);
    return NextResponse.json({ details: await detailsPayload(admin, registration.id), cancellationRequired: registration.status !== "cancelled" }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Refund details could not be loaded.";
    const status = message.includes("sign in") ? 401 : message.includes("not found") ? 404 : message.includes("not allowed") || message.includes("customer account") || message.includes("Use a customer") ? 403 : message.includes("set up") ? 503 : 400;
    return fail(message, status);
  }
}
export async function POST(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  let uploadedPath: string | null = null;
  try {
    const { registrationId } = await params;
    const { admin, customer, registration, user } = await context(request, registrationId);
    if (registration.payment_status === "refunded") return fail("This GCash refund has already been completed.", 409);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return fail("Send the GCash details using the form.", 415);
    const form = await request.formData();
    const gcashName = String(form.get("gcashName") ?? "").trim();
    const gcashNumber = String(form.get("gcashNumber") ?? "").trim();
    const qrFile = form.get("qrFile");
    if (gcashName.length < 2 || gcashName.length > 120) return fail("Enter the name registered to your GCash account.");
    if (!/^\+?[0-9][0-9\s-]{6,19}$/.test(gcashNumber)) return fail("Enter a valid GCash mobile number.");
    const gcashDigits = gcashNumber.replace(/[^0-9]/g, "");
    if (gcashDigits.length < 7 || gcashDigits.length > 15) return fail("Enter a valid GCash mobile number.");
    if (qrFile != null && !(qrFile instanceof File)) return fail("Choose a valid QR image.");
    if (qrFile instanceof File && qrFile.size > 0 && (!MIME.has(qrFile.type.toLowerCase()) || qrFile.size > 10 * 1024 * 1024)) return fail("Use a JPG, PNG or WebP QR image up to 10 MB.");
    const { data: existing, error: existingError } = await admin.from("event_gcash_refund_details")
      .select("id,gcash_qr_path,refund_receipt_path,submitted_at").eq("registration_id", registration.id).maybeSingle();
    if (existingError) return fail("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.", 503);
    if (existing) return fail("Your GCash refund details have already been submitted and cannot be changed. Contact LNR Cycle Center through Messages if a correction is needed.", 409);
    // The unique registration_id constraint also blocks concurrent repeat requests.
    let qrPath: string | null = null;
    if (qrFile instanceof File && qrFile.size > 0) {
      const path = `customers/${customer.id}/events/${registration.id}/qr/${randomUUID()}.${ext(qrFile.type.toLowerCase())}`;
      const { error } = await admin.storage.from(BUCKET).upload(path, Buffer.from(await qrFile.arrayBuffer()), { contentType: qrFile.type.toLowerCase(), upsert: false, cacheControl: "0" });
      if (error) return fail("The GCash QR image could not be uploaded. Please try again.", 503);
      uploadedPath = path; qrPath = path;
    }
    if (registration.status === "registered") {
      // Match the order flow: lock and revalidate the registration in Postgres
      // so an admin approval/rejection cannot race the customer's refund request.
      const { error: submitError } = await admin.rpc("lnr_submit_customer_event_gcash_refund_details", {
        p_registration: registration.id,
        p_user: user.id,
        p_gcash_name: gcashName,
        p_gcash_number: gcashNumber,
        p_gcash_qr_path: qrPath,
      });
      if (submitError) {
        if (uploadedPath) await admin.storage.from(BUCKET).remove([uploadedPath]);
        const message = submitError.message || "Your event cancellation and refund details could not be saved.";
        if (submitError.message?.includes("function") || submitError.code === "PGRST202") {
          return fail("Apply migration 0059_event_gcash_refund_submission.sql, then try again.", 503);
        }
        const alreadySubmitted = /already been submitted|already submitted/i.test(message);
        return fail(message, alreadySubmitted ? 409 : 400);
      }
    } else {
      // Keep support for older registrations that were cancelled before this
      // pending-until-settlement workflow was introduced.
      const { error: saveError } = await admin.from("event_gcash_refund_details").insert({
        registration_id: registration.id, customer_id: customer.id, gcash_name: gcashName, gcash_number: gcashNumber,
        gcash_qr_path: qrPath,
      });
      if (saveError) {
        if (uploadedPath) await admin.storage.from(BUCKET).remove([uploadedPath]);
        if (saveError.code === "23505") {
          return fail("Your GCash refund details have already been submitted and cannot be changed. Contact LNR Cycle Center through Messages if a correction is needed.", 409);
        }
        return fail("Your GCash refund details could not be saved. Please try again.", 503);
      }
    }
    revalidatePath("/profile"); revalidatePath("/my-events"); revalidatePath("/admin/registrations"); revalidatePath("/admin/events"); revalidatePath(`/profile/events/${registration.id}`);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (uploadedPath) { const admin = getAdminClient(); if (admin) await admin.storage.from(BUCKET).remove([uploadedPath]); }
    const message = error instanceof Error ? error.message : "GCash refund details could not be saved.";
    const status = message.includes("sign in") ? 401 : message.includes("not found") ? 404 : message.includes("not allowed") || message.includes("customer account") || message.includes("Use a customer") ? 403 : message.includes("unavailable") ? 503 : 400;
    return fail(message, status);
  }
}
