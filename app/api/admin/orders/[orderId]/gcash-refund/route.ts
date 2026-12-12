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
function originAllowed(request: Request) {
  const origin = request.headers.get("origin");
  return !(origin && origin !== new URL(request.url).origin) && request.headers.get("sec-fetch-site") !== "cross-site";
}
function ext(mime: string) { return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg"; }
async function adminContext(request: Request, orderId: string) {
  if (!originAllowed(request)) throw new Error("Request not allowed.");
  if (!UUID.test(orderId)) throw new Error("Invalid order reference.");
  const user = await getAdminUser();
  if (!user || !isAdmin(user)) throw new Error("Administrator access required.");
  const admin = getAdminClient();
  if (!admin) throw new Error("The shop service is unavailable.");
  const { data: order, error } = await admin.from("orders")
    .select("id,order_number,customer_name,total,status,payment_method,payment_status")
    .eq("id", orderId).maybeSingle();
  if (error || !order) throw new Error("Order not found.");
  const { data: payment, error: paymentError } = await admin.from("gcash_payments")
    .select("sender_name,phone_number,reference_number,screenshot_url,status,rejection_reason").eq("order_id", order.id).maybeSingle();
  if (paymentError) throw new Error("GCash payment information could not be loaded.");
  const { data: refund, error: refundError } = await admin.from("order_gcash_refund_details")
    .select("refund_receipt_path").eq("order_id", order.id).maybeSingle();
  if (refundError) throw new Error("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.");
  if (!refund || refund.refund_receipt_path) throw new Error("This order has no unsettled customer GCash refund request.");
  if (!["pending", "cancelled"].includes(order.status) || order.payment_method !== "gcash" || Number(order.total) <= 0 ||
      ["rejected", "failed"].includes(order.payment_status) || payment?.status === "rejected") {
    throw new Error("This order is not eligible for GCash refund processing.");
  }
  const paymentStatus = order.payment_status === "refunded" ? "refunded" : payment?.status === "paid" ? "paid" : order.payment_status;
  return { user, admin, order, paymentStatus, payment };
}
async function buildPayload(admin: NonNullable<ReturnType<typeof getAdminClient>>, order: { id: string; customer_name: string; payment_status: string }, payment: { sender_name: string; phone_number: string; reference_number: string | null; screenshot_url: string; status: string; rejection_reason: string | null } | null) {
  const { data, error } = await admin.from("order_gcash_refund_details")
    .select("gcash_name,gcash_number,gcash_qr_path,refund_receipt_path,submitted_at,receipt_uploaded_at")
    .eq("order_id", order.id).maybeSingle();
  if (error) throw new Error("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.");
  if (!data) return { customerName: order.customer_name, paymentStatus: order.payment_status, details: null };
  const [qr, receipt] = await Promise.all([
    data.gcash_qr_path ? admin.storage.from(BUCKET).createSignedUrl(data.gcash_qr_path, 300) : Promise.resolve({ data: null, error: null }),
    data.refund_receipt_path ? admin.storage.from(BUCKET).createSignedUrl(data.refund_receipt_path, 300) : Promise.resolve({ data: null, error: null }),
  ]);
  return {
    customerName: order.customer_name,
    paymentStatus: order.payment_status,
    paymentProof: payment ? {
      senderName: payment.sender_name,
      phoneNumber: payment.phone_number,
      referenceNumber: payment.reference_number,
      screenshotUrl: await paymentProofUrl(payment.screenshot_url),
      status: payment.status,
      rejectionReason: payment.rejection_reason,
    } : null,
    details: {
      gcashName: data.gcash_name,
      gcashNumber: data.gcash_number,
      qrUrl: qr.data?.signedUrl ?? null,
      receiptUrl: receipt.data?.signedUrl ?? null,
      submittedAt: data.submitted_at,
      receiptUploadedAt: data.receipt_uploaded_at,
    },
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const { orderId } = await params;
    const { admin, order, paymentStatus, payment } = await adminContext(request, orderId);
    return NextResponse.json(await buildPayload(admin, { ...order, payment_status: paymentStatus }, payment), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Refund details could not be loaded.";
    const status = message.includes("Administrator") ? 403 : message.includes("not found") ? 404 : message.includes("set up") || message.includes("unavailable") ? 503 : message.includes("not allowed") ? 403 : 400;
    return fail(message, status);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  let uploadedPath: string | null = null;
  try {
    const { orderId } = await params;
    const { user, admin, order, paymentStatus } = await adminContext(request, orderId);
    if (!["paid", "refunded"].includes(paymentStatus)) return fail("Approve the submitted GCash payment before uploading the refund receipt.", 409);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return fail("Choose a refund receipt image.", 415);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1) return fail("Choose a refund receipt screenshot.");
    if (!MIME.has(file.type.toLowerCase()) || file.size > 10 * 1024 * 1024) return fail("Use a JPG, PNG or WebP receipt image up to 10 MB.");
    const { data: existing, error: lookupError } = await admin.from("order_gcash_refund_details")
      .select("gcash_name,gcash_number,refund_receipt_path").eq("order_id", order.id).maybeSingle();
    if (lookupError) return fail("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.", 503);
    if (!existing) return fail("The customer has not submitted GCash refund details yet.", 409);

    const path = `admin/${order.id}/receipt/${randomUUID()}.${ext(file.type.toLowerCase())}`;
    const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type.toLowerCase(), upsert: false, cacheControl: "0",
    });
    if (uploadError) return fail("The refund receipt could not be uploaded. Please try again.", 503);
    uploadedPath = path;

    const { error: settleError } = await admin.rpc("lnr_complete_order_gcash_refund", {
      p_order: order.id, p_admin: user.id, p_receipt_path: path,
    });
    if (settleError) {
      await admin.storage.from(BUCKET).remove([path]);
      uploadedPath = null;
      return fail(settleError.message || "The refund could not be marked as completed.", 409);
    }
    uploadedPath = null;
    revalidatePath("/admin/orders");
    revalidatePath("/profile");
    revalidatePath(`/profile/orders/${order.id}`);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (uploadedPath) {
      const admin = getAdminClient();
      if (admin) await admin.storage.from(BUCKET).remove([uploadedPath]);
    }
    const message = error instanceof Error ? error.message : "The refund receipt could not be saved.";
    const status = message.includes("Administrator") ? 403 : message.includes("not found") ? 404 : message.includes("unavailable") || message.includes("set up") ? 503 : message.includes("not allowed") ? 403 : 400;
    return fail(message, status);
  }
}
