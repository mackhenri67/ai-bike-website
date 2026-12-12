"use server";

import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { canReviewOrderProducts, isReturnRequestBlockingRating } from "@/lib/account-orders";

export type ProductReviewActionResult = { error: string | null; success: boolean };

export async function submitProductReview(formData: FormData): Promise<ProductReviewActionResult> {
  const user = await requireCustomer();
  const admin = getAdminClient();
  if (!admin) return { error: "The product review service is not configured.", success: false };

  const productId = String(formData.get("productId") ?? "");
  const orderId = String(formData.get("orderId") ?? "");
  const rating = Number(formData.get("rating"));
  const reviewText = String(formData.get("reviewText") ?? "").trim();
  const consent = formData.get("publicConsent") === "on";
  const photoValue = formData.get("photo");
  const photo = photoValue instanceof File && photoValue.size > 0 ? photoValue : null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(productId) || !uuidPattern.test(orderId)) return { error: "The product or purchase reference is invalid.", success: false };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "Choose a rating from 1 to 5 stars.", success: false };
  if (reviewText.length < 5 || reviewText.length > 600) return { error: "Write a review between 5 and 600 characters.", success: false };
  if (!consent) return { error: "Please agree to display your name, rating, and review publicly on this product page.", success: false };
  if (photo && photo.size > 5 * 1024 * 1024) return { error: "The photo must be 5 MB or smaller.", success: false };
  if (photo && !["image/jpeg", "image/png", "image/webp"].includes(photo.type)) return { error: "Only JPG, PNG, and WebP photos are supported.", success: false };

  const customer = await getCustomerByAuthUserId(user.id);
  if (!customer || customer.status !== "active") return { error: "Your active customer account could not be found.", success: false };

  const { data: product } = await admin.from("products").select("id,slug").eq("id", productId).eq("status", "active").maybeSingle();
  if (!product) return { error: "This product is no longer available for review.", success: false };

  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,customer_id,status,payment_status,custom_build_id").eq("id", orderId).eq("customer_id", customer.id).maybeSingle();
  if (orderError || !order || !canReviewOrderProducts({
    status: order.status,
    payment_status: order.payment_status,
    gcash_refund_pending: false,
  })) return { error: "You can review this product after delivery or once its refund has been completed.", success: false };

  if (order.custom_build_id) return { error: "Custom bike builds use the separate build review form.", success: false };
  const { data: purchasedItem, error: itemError } = await admin.from("order_items")
    .select("id").eq("order_id", orderId).eq("product_id", productId).limit(1).maybeSingle();
  if (itemError || !purchasedItem) return { error: "This product was not found in the completed order.", success: false };

  // Returns are item-specific: a request for one product must not block
  // ratings for other delivered items in the same order.
  const { data: returnRequests, error: returnRequestError } = await admin.from("return_requests")
    .select("status,order_item_id").eq("order_id", orderId).eq("customer_id", customer.id);
  if (returnRequestError) return { error: "We could not verify this item's return/refund status. Please try again.", success: false };
  if ((returnRequests ?? []).some((request) =>
    isReturnRequestBlockingRating(request.status) &&
    (request.order_item_id === null || request.order_item_id === purchasedItem.id)
  )) return { error: "This product cannot be rated because it has an active or completed return/refund request.", success: false };

  const { data: existing, error: existingError } = await admin.from("customer_product_reviews")
    .select("id,status,image_path").eq("customer_id", customer.id).eq("product_id", productId).maybeSingle();
  if (existingError) return { error: "Could not check your previous review. Please try again.", success: false };
  if (existing && existing.status !== "rejected") return { error: "You have already submitted a review for this product.", success: false };

  let uploadedPhotoPath: string | null = null;
  if (photo) {
    const extension = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
    uploadedPhotoPath = `${user.id}/${productId}/${crypto.randomUUID()}.${extension}`;
    const bytes = new Uint8Array(await photo.arrayBuffer());
    const { error: uploadError } = await admin.storage
      .from("customer-product-reviews")
      .upload(uploadedPhotoPath, bytes, { contentType: photo.type, upsert: false });
    if (uploadError) return { error: "The product photo could not be uploaded. Please try again.", success: false };
  }

  const parts = customer.full_name.trim().split(/\s+/).filter(Boolean);
  const displayName = parts.length > 1 ? parts[0] + " " + parts[parts.length - 1][0] + "." : parts[0] || "LNR Customer";
  const payload = {
    product_id: productId, order_id: orderId, customer_id: customer.id, rating,
    review_text: reviewText, image_path: uploadedPhotoPath ?? existing?.image_path ?? null,
    public_display_name: displayName, status: "approved",
    admin_note: null, reviewed_at: null, reviewed_by: null, updated_at: new Date().toISOString(),
  };
  const result = existing
    ? await admin.from("customer_product_reviews").update(payload).eq("id", existing.id)
    : await admin.from("customer_product_reviews").insert(payload);
  if (result.error) {
    if (uploadedPhotoPath) await admin.storage.from("customer-product-reviews").remove([uploadedPhotoPath]);
    return {
      error: result.error.code === "23505" ? "You have already submitted a review for this product." : "Your product review could not be saved. Please try again.",
      success: false,
    };
  }
  if (uploadedPhotoPath && existing?.image_path) {
    await admin.storage.from("customer-product-reviews").remove([existing.image_path]);
  }

  revalidatePath("/products/" + product.slug);
  revalidatePath("/products");
  revalidatePath("/profile");
  return { error: null, success: true };
}
