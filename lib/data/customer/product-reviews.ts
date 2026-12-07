import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type {
  CustomerProductOwnReview,
  CustomerProductReviewSummary,
  ProductReviewPageData,
} from "@/lib/data/types";

/**
 * Product reviews are intentionally isolated from custom-build reviews.
 * This query is used only by an individual product detail page.
 */
export async function getProductReviewPageData(
  productId: string,
  customerId: string | null,
): Promise<ProductReviewPageData> {
  const empty: ProductReviewPageData = {
    reviews: [],
    averageRating: null,
    reviewCount: 0,
    eligibleOrderId: null,
    ownReview: null,
  };
  const admin = getAdminClient();
  if (!admin) return empty;

  const { data: publicRows, error: publicError } = await admin
    .from("customer_product_reviews")
    .select("id,rating,review_text,public_display_name,created_at")
    .eq("product_id", productId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    ;

  const reviews: CustomerProductReviewSummary[] = (publicError ? [] : publicRows ?? []).map((row) => ({
    id: row.id,
    rating: Number(row.rating),
    review_text: row.review_text,
    display_name: row.public_display_name,
    created_at: row.created_at,
  }));
  const averageRating = reviews.length
    ? Math.round((reviews.reduce((total, review) => total + review.rating, 0) / reviews.length) * 10) / 10
    : null;

  if (!customerId) {
    return { ...empty, reviews, averageRating, reviewCount: reviews.length };
  }

  const { data: ownRow } = await admin
    .from("customer_product_reviews")
    .select("id,order_id,status,rating,review_text,admin_note")
    .eq("product_id", productId)
    .eq("customer_id", customerId)
    .maybeSingle();

  const ownReview: CustomerProductOwnReview | null = ownRow ? {
    id: ownRow.id,
    order_id: ownRow.order_id,
    status: ownRow.status as CustomerProductOwnReview["status"],
    rating: Number(ownRow.rating),
    review_text: ownRow.review_text,
    admin_note: ownRow.admin_note,
  } : null;

  const { data: completedOrders } = await admin
    .from("orders")
    .select("id,created_at")
    .eq("customer_id", customerId)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(100);

  const orderIds = (completedOrders ?? []).map((order) => order.id);
  let eligibleOrderId: string | null = null;
  if (orderIds.length) {
    const { data: matchingItems } = await admin
      .from("order_items")
      .select("order_id")
      .eq("product_id", productId)
      .in("order_id", orderIds);
    const matchingOrderIds = new Set((matchingItems ?? []).map((item) => item.order_id));
    eligibleOrderId = (completedOrders ?? []).find((order) => matchingOrderIds.has(order.id))?.id ?? null;
  }

  return {
    reviews,
    averageRating,
    reviewCount: reviews.length,
    eligibleOrderId,
    ownReview,
  };
}


/** Returns one customer-owned review per product for the signed-in customer's order cards. */
export async function listCustomerProductReviews(
  customerId: string,
): Promise<Map<string, CustomerProductOwnReview>> {
  const admin = getAdminClient();
  if (!admin || !customerId) return new Map();
  const { data, error } = await admin
    .from("customer_product_reviews")
    .select("id,product_id,order_id,status,rating,review_text,admin_note")
    .eq("customer_id", customerId);
  if (error || !data) return new Map();

  return new Map(data.map((row) => [
    row.product_id,
    {
      id: row.id,
      order_id: row.order_id,
      status: row.status as CustomerProductOwnReview["status"],
      rating: Number(row.rating),
      review_text: row.review_text,
      admin_note: row.admin_note,
    },
  ]));
}
