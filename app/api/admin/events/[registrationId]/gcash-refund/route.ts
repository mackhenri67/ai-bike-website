import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";
import { paymentProofUrl } from "@/lib/storage/proofs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const BUCKET = "order-gcash-refunds";
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function adminContext(request: Request, id: string) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new Error("Request not allowed.");
  if (!UUID.test(id)) throw new Error("Invalid registration reference.");
  const user = await getAdminUser();
  if (!user || !isAdmin(user)) throw new Error("Administrator access required.");
  const admin = getAdminClient();
  if (!admin) throw new Error("The shop service is unavailable.");
  const { data: registration, error } = await admin.from("event_registrations")
    .select("id,registration_code,customer_name,amount_paid,status,payment_method,payment_status,proof_screenshot_url,payment_sender_name,payment_phone_number,reference_number,rejection_reason,attendance_status").eq("id", id).maybeSingle();
  if (error || !registration) throw new Error("Registration not found.");
  const { data: refund, error: refundError } = await admin.from("event_gcash_refund_details")
    .select("refund_receipt_path").eq("registration_id", registration.id).maybeSingle();
  if (refundError) throw new Error("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.");
  if (!refund || refund.refund_receipt_path) throw new Error("This registration has no unsettled customer GCash refund request.");
  if (!["registered", "cancelled"].includes(registration.status) || registration.payment_method !== "gcash" ||
      Number(registration.amount_paid) <= 0 || registration.attendance_status === "completed" ||
      ["rejected", "failed"].includes(registration.payment_status)) {
    throw new Error("This registration is not eligible for GCash refund processing.");
  }
  return { user, admin, registration };
}
async function buildPayload(admin: NonNullable<ReturnType<typeof getAdminClient>>, registration: { id: string; customer_name: string; payment_status: string; payment_sender_name: string | null; payment_phone_number: string | null; reference_number: string | null; proof_screenshot_url: string | null; rejection_reason: string | null }) {
  const { data, error } = await admin.from("event_gcash_refund_details")
    .select("gcash_name,gcash_number,gcash_qr_path,refund_receipt_path,submitted_at,receipt_uploaded_at")
    .eq("registration_id", registration.id).maybeSingle();
  if (error) throw new Error("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.");
  if (!data) return { customerName: registration.customer_name, paymentStatus: registration.payment_status, details: null };
  const [qr, receipt] = await Promise.all([
    data.gcash_qr_path ? admin.storage.from(BUCKET).createSignedUrl(data.gcash_qr_path, 300) : Promise.resolve({ data: null, error: null }),
    data.refund_receipt_path ? admin.storage.from(BUCKET).createSignedUrl(data.refund_receipt_path, 300) : Promise.resolve({ data: null, error: null }),
  ]);
  return { customerName: registration.customer_name, paymentStatus: registration.payment_status,
    paymentProof: registration.proof_screenshot_url ? {
      senderName: registration.payment_sender_name,
      phoneNumber: registration.payment_phone_number,
      referenceNumber: registration.reference_number,
      screenshotUrl: await paymentProofUrl(registration.proof_screenshot_url),
      status: registration.payment_status,
      rejectionReason: registration.rejection_reason,
    } : null,
    details: {
    gcashName: data.gcash_name, gcashNumber: data.gcash_number,
    qrUrl: qr.data?.signedUrl ?? null, receiptUrl: receipt.data?.signedUrl ?? null,
    submittedAt: data.submitted_at, receiptUploadedAt: data.receipt_uploaded_at,
  }};
}
export async function GET(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  try {
    const { registrationId } = await params; const { admin, registration } = await adminContext(request, registrationId);
    return NextResponse.json(await buildPayload(admin, registration), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Refund details could not be loaded.";
    const status = message.includes("Administrator") || message.includes("not allowed") ? 403 : message.includes("not found") ? 404 : message.includes("set up") || message.includes("unavailable") ? 503 : 400;
    return fail(message, status);
  }
}
export async function POST(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  let uploadedPath: string | null = null;
  try {
    const { registrationId } = await params; const { user, admin, registration } = await adminContext(request, registrationId);
    if (!["paid", "refunded"].includes(registration.payment_status)) return fail("Approve the submitted GCash payment before uploading the refund receipt.", 409);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return fail("Choose a refund receipt image.", 415);
    const form = await request.formData(); const file = form.get("file");
    if (!(file instanceof File) || file.size < 1) return fail("Choose a refund receipt screenshot.");
    if (!MIME.has(file.type.toLowerCase()) || file.size > 10 * 1024 * 1024) return fail("Use a JPG, PNG or WebP receipt image up to 10 MB.");
    const { data: existing, error } = await admin.from("event_gcash_refund_details")
      .select("gcash_name,gcash_number,refund_receipt_path").eq("registration_id", registration.id).maybeSingle();
    if (error) return fail("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.", 503);
    if (!existing) return fail("The customer has not submitted GCash refund details yet.", 409);
    const path = `admin/events/${registration.id}/receipt/${randomUUID()}.${file.type.toLowerCase() === "image/png" ? "png" : file.type.toLowerCase() === "image/webp" ? "webp" : "jpg"}`;
    const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type.toLowerCase(), upsert: false, cacheControl: "0" });
    if (uploadError) return fail("The refund receipt could not be uploaded. Please try again.", 503);
    uploadedPath = path;
    const { error: settleError } = await admin.rpc("lnr_complete_event_gcash_refund", {
      p_registration: registration.id, p_admin: user.id, p_receipt_path: path,
    });
    if (settleError) {
      await admin.storage.from(BUCKET).remove([path]); uploadedPath = null;
      return fail(settleError.message || "The refund could not be marked as completed.", 409);
    }
    uploadedPath = null;
    revalidatePath("/admin/events"); revalidatePath("/profile"); revalidatePath(`/profile/events/${registration.id}`);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (uploadedPath) { const admin = getAdminClient(); if (admin) await admin.storage.from(BUCKET).remove([uploadedPath]); }
    const message = error instanceof Error ? error.message : "The refund receipt could not be saved.";
    const status = message.includes("Administrator") || message.includes("not allowed") ? 403 : message.includes("not found") ? 404 : message.includes("unavailable") || message.includes("set up") ? 503 : 400;
    return fail(message, status);
  }
}
