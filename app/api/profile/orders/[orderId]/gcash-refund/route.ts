import { getGcashCancellationEligibility } from "@/lib/account-orders";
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
function allowedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !(origin && origin !== new URL(request.url).origin) && request.headers.get("sec-fetch-site") !== "cross-site";
}
function imageExtension(mime: string) {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
}
async function context(request: Request, rawId: string) {
  if (!allowedOrigin(request)) throw new Error("Request not allowed.");
  if (!UUID.test(rawId)) throw new Error("Invalid order reference.");
  const user = await getUser();
  if (!user) throw new Error("Please sign in to continue.");
  if (isAdminOrStaff(user)) throw new Error("Use a customer account.");
  const admin = getAdminClient();
  if (!admin) throw new Error("The shop service is unavailable.");
  const { data: customer, error: customerError } = await admin.from("customers")
    .select("id").eq("auth_user_id", user.id).eq("status", "active").maybeSingle();
  if (customerError || !customer) throw new Error("An active customer account is required.");
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,order_number,customer_id,total,status,payment_method,payment_status")
    .eq("id", rawId).maybeSingle();
  if (orderError || !order || order.customer_id !== customer.id) throw new Error("Order not found.");
  const { data: payment, error: paymentError } = await admin.from("gcash_payments")
    .select("status").eq("order_id", order.id).maybeSingle();
  if (paymentError) throw new Error("We could not verify the GCash payment. Please try again.");
  const eligibility = getGcashCancellationEligibility({
    paymentMethod: order.payment_method,
    orderPaymentStatus: order.payment_status,
    gcashPaymentStatus: payment?.status,
    total: Number(order.total),
  });
  if (!["pending", "cancelled"].includes(order.status) || eligibility !== "refund_required") {
    throw new Error("GCash refund details are available only when a GCash payment has been submitted or verified.");
  }
  return { admin, customer, order, user };
}
async function responseDetails(admin: NonNullable<ReturnType<typeof getAdminClient>>, orderId: string) {
  const { data, error } = await admin.from("order_gcash_refund_details")
    .select("gcash_name,gcash_number,gcash_qr_path,refund_receipt_path,submitted_at,receipt_uploaded_at")
    .eq("order_id", orderId).maybeSingle();
  if (error) throw new Error("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.");
  if (!data) return null;
  const [qr, receipt] = await Promise.all([
    data.gcash_qr_path ? admin.storage.from(BUCKET).createSignedUrl(data.gcash_qr_path, 300) : Promise.resolve({ data: null, error: null }),
    data.refund_receipt_path ? admin.storage.from(BUCKET).createSignedUrl(data.refund_receipt_path, 300) : Promise.resolve({ data: null, error: null }),
  ]);
  return {
    gcashName: data.gcash_name,
    gcashNumber: data.gcash_number,
    qrUrl: qr.data?.signedUrl ?? null,
    receiptUrl: receipt.data?.signedUrl ?? null,
    submittedAt: data.submitted_at,
    receiptUploadedAt: data.receipt_uploaded_at,
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const { orderId } = await params;
    const { admin, order } = await context(request, orderId);
    return NextResponse.json({
      details: await responseDetails(admin, order.id),
      cancellationRequired: order.status !== "cancelled",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Refund details could not be loaded.";
    const status = message.includes("sign in") ? 401 : message.includes("not found") ? 404 : message.includes("not allowed") || message.includes("customer account") || message.includes("Use a customer") ? 403 : message.includes("set up") ? 503 : 400;
    return fail(message, status);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  let uploadedPath: string | null = null;
  try {
    const { orderId } = await params;
    const { admin, customer, order, user } = await context(request, orderId);
    if (order.payment_status === "refunded") return fail("This GCash refund has already been completed.", 409);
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

    const { data: existing, error: existingError } = await admin.from("order_gcash_refund_details")
      .select("id,gcash_qr_path,refund_receipt_path,submitted_at").eq("order_id", order.id).maybeSingle();
    if (existingError) return fail("GCash refund details are not set up yet. Apply migration 0052_gcash_cancellation_refunds.sql.", 503);
    if (existing) return fail("Your GCash refund details have already been submitted and cannot be changed. Contact LNR Cycle Center through Messages if a correction is needed.", 409);

    // Customer refund destination details are first-submission-only. The unique
    // order_id constraint is the final guard against concurrent repeat requests.
    let qrPath: string | null = null;
    if (qrFile instanceof File && qrFile.size > 0) {
      const path = `customers/${customer.id}/orders/${order.id}/qr/${randomUUID()}.${imageExtension(qrFile.type.toLowerCase())}`;
      const { error } = await admin.storage.from(BUCKET).upload(path, Buffer.from(await qrFile.arrayBuffer()), {
        contentType: qrFile.type.toLowerCase(), upsert: false, cacheControl: "0",
      });
      if (error) return fail("The GCash QR image could not be uploaded. Please try again.", 503);
      uploadedPath = path;
      qrPath = path;
    }

    if (order.status === "pending") {
      const { error: submitError } = await admin.rpc("lnr_submit_customer_gcash_refund_details", {
        p_order: order.id,
        p_user: user.id,
        p_gcash_name: gcashName,
        p_gcash_number: gcashNumber,
        p_gcash_qr_path: qrPath,
      });
      if (submitError) {
        if (uploadedPath) await admin.storage.from(BUCKET).remove([uploadedPath]);
        const message = submitError.message || "Your cancellation and refund details could not be saved.";
        const alreadySubmitted = /already|only be cancelled while still processing/i.test(message);
        return fail(
          submitError.message?.includes("function") || submitError.code === "PGRST202"
            ? "Apply migration 0053_customer_gcash_refund_submission.sql, then try again."
            : message,
          alreadySubmitted ? 409 : 503,
        );
      }
    } else {
      // Preserve compatibility for older orders cancelled before this workflow.
      const { error: saveError } = await admin.from("order_gcash_refund_details").insert({
        order_id: order.id,
        customer_id: customer.id,
        gcash_name: gcashName,
        gcash_number: gcashNumber,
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
    revalidatePath("/profile");
    revalidatePath("/admin/orders");
    revalidatePath(`/profile/orders/${order.id}`);
    return NextResponse.json({ ok: true, refundPending: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (uploadedPath) {
      const admin = getAdminClient();
      if (admin) await admin.storage.from(BUCKET).remove([uploadedPath]);
    }
    const message = error instanceof Error ? error.message : "GCash refund details could not be saved.";
    const status = message.includes("sign in") ? 401 : message.includes("not found") ? 404 : message.includes("not allowed") || message.includes("customer account") || message.includes("Use a customer") ? 403 : message.includes("unavailable") ? 503 : 400;
    return fail(message, status);
  }
}
