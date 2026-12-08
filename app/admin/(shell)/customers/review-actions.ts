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
