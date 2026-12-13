"use server";

import { revalidatePath } from "next/cache";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { recordStaffActivity } from "@/lib/admin/staff-activity";
import { getAdminClient } from "@/lib/supabase/admin";

export async function removeBuildReview(
  reviewId: string,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reviewId))
    return { error: "Invalid review reference." };

  const admin = getAdminClient();
  if (!admin) return { error: "The review service is not configured." };

  const { data: review, error: readError } = await admin
    .from("customer_build_reviews")
    .select("id,image_path,order_id")
    .eq("id", reviewId)
    .maybeSingle();
  if (readError || !review)
    return { error: "This review could not be found. Refresh and try again." };

  const { error: deleteError } = await admin
    .from("customer_build_reviews")
    .delete()
    .eq("id", reviewId);
  if (deleteError)
    return { error: "The review could not be removed. Please try again." };

  if (review.image_path) {
    await admin.storage.from("customer-build-reviews").remove([review.image_path]);
  }

  await recordStaffActivity(user, {
    action: "build_review_removed",
    description: "Removed a customer custom-build review",
    entityType: "build_review",
    entityId: reviewId,
    entityLabel: `Review for order ${review.order_id.slice(0, 8)}`,
  });
  revalidatePath("/admin/customers");
  revalidatePath("/admin/messages");
  revalidatePath("/");
  revalidatePath("/profile");
  return { error: null };
}


export async function saveCustomerReviewReply(
  reviewType: "custom-build" | "product",
  reviewId: string,
  reply: string,
): Promise<{ error: string | null; reply: string | null }> {
  const user = await requireAdminOrStaff();
  if (!["custom-build", "product"].includes(reviewType))
    return { error: "Invalid review type.", reply: null };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reviewId))
    return { error: "Invalid review reference.", reply: null };

  const normalizedReply = reply.trim();
  if (normalizedReply.length > 1500)
    return { error: "Replies must be 1,500 characters or fewer.", reply: null };

  const admin = getAdminClient();
  if (!admin) return { error: "The review service is not configured.", reply: null };

  const table = reviewType === "custom-build" ? "customer_build_reviews" : "customer_product_reviews";
  const { data: review, error } = await admin
    .from(table)
    .update({ admin_reply: normalizedReply || null, updated_at: new Date().toISOString() })
    .eq("id", reviewId)
    .select("id,order_id,product_id")
    .maybeSingle();

  if (error || !review)
    return { error: "The reply could not be saved. Check that the review is still available and that the review-reply migration has been applied.", reply: null };

  await recordStaffActivity(user, {
    action: reviewType === "custom-build" ? "custom_build_review_replied" : "product_review_replied",
    description: reviewType === "custom-build" ? "Replied to a customer custom-build review" : "Replied to a customer product review",
    entityType: reviewType === "custom-build" ? "build_review" : "product_review",
    entityId: reviewId,
    entityLabel: reviewType === "custom-build" ? "Custom-build review" : "Product review",
  });

  if (reviewType === "custom-build") {
    revalidatePath("/");
    revalidatePath("/profile");
  } else if (review.product_id) {
    const { data: product } = await admin.from("products").select("slug").eq("id", review.product_id).maybeSingle();
    if (product?.slug) revalidatePath("/products/" + product.slug);
    revalidatePath("/products");
  }
  revalidatePath("/admin/messages");
  return { error: null, reply: normalizedReply || null };
}
