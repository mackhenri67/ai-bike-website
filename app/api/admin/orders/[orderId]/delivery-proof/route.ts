import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAdminUser } from "@/lib/supabase/server";
import { isAdmin, isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
const MAX_PHOTOS = 5;
const MAX_SIZE = 10 * 1024 * 1024;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const user = await getAdminUser();
  if (!user || (!isAdmin(user) && !isStaff(user))) return NextResponse.json({ error: "Administrator or staff access required." }, { status: 401 });
  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "Storage is unavailable." }, { status: 503 });
  const { orderId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId))
    return NextResponse.json({ error: "Invalid order." }, { status: 400 });

  const form = await request.formData();
  const note = String(form.get("note") ?? "").trim();
  const photos = form.getAll("photos").filter((value): value is File => value instanceof File && value.size > 0);
  if (note.length > 1000) return NextResponse.json({ error: "Delivery note must be 1,000 characters or fewer." }, { status: 400 });
  if (photos.length === 0) return NextResponse.json({ error: "Upload at least one proof of delivery photo before completing this order." }, { status: 400 });
  if (photos.length > MAX_PHOTOS) return NextResponse.json({ error: "Upload no more than five delivery photos." }, { status: 400 });
  if (photos.some((file) => !ALLOWED.has(file.type) || file.size > MAX_SIZE))
    return NextResponse.json({ error: "Each photo must be PNG, JPG or WebP and no larger than 10 MB." }, { status: 400 });

  const { data: order, error: orderError } = await admin.from("orders").select("id,customer_id,status,fulfillment_stage").eq("id", orderId).maybeSingle();
  if (orderError || !order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  if (order.status !== "shipping") return NextResponse.json({ error: "Only shipping orders can be marked as delivered." }, { status: 409 });
  if (order.fulfillment_stage !== "out_for_delivery") return NextResponse.json({ error: "Move the order to Out for Delivery before completing it." }, { status: 409 });
  const { data: customer, error: customerError } = order.customer_id
    ? await admin.from("customers").select("auth_user_id").eq("id", order.customer_id).maybeSingle()
    : { data: null, error: null };
  const customerAuthUserId = customer?.auth_user_id ?? null;
  if (customerError) return NextResponse.json({ error: "Customer details could not be checked." }, { status: 500 });
  if (!customerAuthUserId) return NextResponse.json({ error: "This order is not linked to a customer account, so customer-visible delivery proof cannot be attached." }, { status: 400 });

  const paths: string[] = [];
  for (const file of photos) {
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = customerAuthUserId + "/orders/" + orderId + "/delivery/" + crypto.randomUUID() + "." + ext;
    const { error } = await admin.storage.from("payment-proofs").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "0" });
    if (error) {
      if (paths.length) await admin.storage.from("payment-proofs").remove(paths);
      return NextResponse.json({ error: "A delivery photo could not be uploaded. Please try again." }, { status: 500 });
    }
    paths.push(path);
  }

  if (note || paths.length) {
    const { error } = await admin.from("order_delivery_proofs").upsert({
      order_id: orderId, note: note || null, photo_paths: paths, created_by: user.id, updated_at: new Date().toISOString()
    }, { onConflict: "order_id" });
    if (error) {
      if (paths.length) await admin.storage.from("payment-proofs").remove(paths);
      return NextResponse.json({ error: "Delivery proof could not be saved." }, { status: 500 });
    }
  }

  const statusResult = await admin.rpc("lnr_set_order_status", {
    p_order: orderId, p_status: "completed", p_admin: user.id,
    p_note: note ? "Delivery confirmed: " + note : "Delivery confirmed"
  });
  if (statusResult.error) return NextResponse.json({ error: statusResult.error.message || "Order could not be completed." }, { status: 500 });

  revalidatePath("/admin/orders");
  revalidatePath("/profile");
  return NextResponse.json({ ok: true });
}
