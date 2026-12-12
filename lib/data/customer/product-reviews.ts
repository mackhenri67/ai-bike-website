import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type {
  CustomerProductOwnReview,
  CustomerProductReviewSummary,
  ProductReviewPageData,
} from "@/lib/data/types";

async function productReviewImageUrl(path: string | null | undefined): Promise<string | null> {
  const admin = getAdminClient();
  if (!admin || !path) return null;
  const { data, error } = await admin.storage
    .from("customer-product-reviews")
    .createSignedUrl(path, 60 * 60);
  return error ? null : data.signedUrl;
}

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
    .select("id,rating,review_text,image_path,public_display_name,created_at")
    .eq("product_id", productId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    ;

  const reviews: CustomerProductReviewSummary[] = await Promise.all(
    (publicError ? [] : publicRows ?? []).map(async (row) => ({
      id: row.id,
      rating: Number(row.rating),
      review_text: row.review_text,
      display_name: row.public_display_name,
      image_url: await productReviewImageUrl(row.image_path),
      created_at: row.created_at,
    })),
  );
  const averageRating = reviews.length
    ? Math.round((reviews.reduce((total, review) => total + review.rating, 0) / reviews.length) * 10) / 10
    : null;

  if (!customerId) {
    return { ...empty, reviews, averageRating, reviewCount: reviews.length };
  }

  const { data: ownRow } = await admin
    .from("customer_product_reviews")
    .select("id,order_id,status,rating,review_text,image_path,admin_note")
    .eq("product_id", productId)
    .eq("customer_id", customerId)
    .maybeSingle();

  const ownReview: CustomerProductOwnReview | null = ownRow ? {
    id: ownRow.id,
    order_id: ownRow.order_id,
    status: ownRow.status as CustomerProductOwnReview["status"],
    rating: Number(ownRow.rating),
    review_text: ownRow.review_text,
    image_url: await productReviewImageUrl(ownRow.image_path),
    admin_note: ownRow.admin_note,
  } : null;

  const { data: reviewEligibleOrders } = await admin
    .from("orders")
    .select("id,created_at,status,payment_status,custom_build_id")
    .eq("customer_id", customerId)
    .eq("status", "completed")
    .is("custom_build_id", null)
    .neq("payment_status", "refunded")
    .order("created_at", { ascending: false })
    .limit(100);

  const orderIds = (reviewEligibleOrders ?? []).map((order) => order.id);
  let eligibleOrderId: string | null = null;
  if (orderIds.length) {
    const { data: matchingItems, error: itemMatchError } = await admin.from("order_items")
      .select("id,order_id").eq("product_id", productId).in("order_id", orderIds);
    const { data: returnRows, error: returnError } = orderIds.length
      ? await admin.from("return_requests").select("order_id,order_item_id,status")
          .eq("customer_id", customerId).in("order_id", orderIds)
      : { data: [], error: null };
    const blockingRows = (returnRows ?? []).filter((request) =>
      ["pending", "approved", "return_selected", "received", "refunded"].includes(request.status)
    );
    const blockedOrderIds = new Set(blockingRows
      .filter((request) => request.order_item_id === null)
      .map((request) => request.order_id));
    const blockedItemIds = new Set(blockingRows
      .map((request) => request.order_item_id)
      .filter((id): id is string => Boolean(id)));
    const matchingOrderIds = new Set((matchingItems ?? [])
      .filter((item) => !blockedOrderIds.has(item.order_id) && !blockedItemIds.has(item.id))
      .map((item) => item.order_id));
    eligibleOrderId = itemMatchError || returnError ? null
      : (reviewEligibleOrders ?? []).find((order) => matchingOrderIds.has(order.id))?.id ?? null;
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
    .select("id,product_id,order_id,status,rating,review_text,image_path,admin_note")
    .eq("customer_id", customerId);
  if (error || !data) return new Map();

  const entries = await Promise.all(data.map(async (row) => [
    row.product_id,
    {
      id: row.id,
      order_id: row.order_id,
      status: row.status as CustomerProductOwnReview["status"],
      rating: Number(row.rating),
      review_text: row.review_text,
      image_url: await productReviewImageUrl(row.image_path),
      admin_note: row.admin_note,
    },
  ] as const));
  return new Map(entries);
}
