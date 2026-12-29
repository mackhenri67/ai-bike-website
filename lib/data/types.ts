/** Shared result envelope returned by every admin data-access function. */
export type QueryResult<T> = { data: T | null; error: string | null };
export type CategoryRow = {
  customization_axes?: import("@/components/admin/products/categoryConfig").CategoryAxis[] | null;
  id: string; name: string; slug: string; description: string | null; sort_order: number;
  is_active: boolean; created_at: string; updated_at: string;
};
export type ProductStatus = "draft" | "active" | "inactive" | "archived";
export type ProductImageRow = { id: string; product_id: string; url: string; alt: string | null; sort_order: number; is_primary: boolean };
export type ProductVariantRow = {
  options?: Record<string, string>; retired?: boolean; id: string; product_id: string; sku: string | null;
  name: string | null; size: string | null; color: string | null; price: number; stock: number; available: boolean; sort_order: number;
};
export type ProductRow = {
  id: string; category_id: string | null; name: string; slug: string; sku: string | null; description: string | null;
  tagline: string[]; specs: string[]; price: number; compare_at_price: number | null; cost: number | null; stock: number;
  status: ProductStatus; is_featured: boolean; is_new_arrival: boolean; sort_order: number; created_at: string; updated_at: string;
  category?: Pick<CategoryRow, "id" | "name" | "slug"> | null; product_images?: ProductImageRow[]; product_variants?: ProductVariantRow[];
};
export type CustomerRow = {
  id: string; full_name: string; delivery_recipient_name?: string | null; email: string | null; phone: string | null; address: string | null; notes: string | null;
  delivery_location?: { address: string; latitude: number | null; longitude: number | null; label: string | null; landmark: string | null } | null;
  status: "active" | "inactive"; auth_user_id: string | null; created_at: string; updated_at: string;
};
export type OrderStatus = "pending" | "shipping" | "completed" | "cancelled";
export type OrderFulfillmentStage = "order_placed" | "to_pack" | "packing" | "ready_for_dispatch" | "out_for_delivery" | "parts_preparation" | "assembly" | "quality_check" | "ready_for_pickup" | "picked_up" | "delivered" | "cancelled";
export type OrderFulfillmentHistoryRow = { id: string; order_id: string; stage: OrderFulfillmentStage; note: string | null; created_by: string | null; created_at: string };
export type PaymentMethod = "gcash" | "cod" | "cash";
export type PaymentStatus = "pending" | "paid" | "failed" | "refunded" | "rejected";
export type OrderItemRow = {
  is_custom_item?: boolean;
  product?: { product_images?: { url: string; is_primary: boolean; sort_order: number }[] } | null;
  product_review?: CustomerProductOwnReview | null;
  id: string; order_id: string; product_id: string | null; product_variant_id: string | null; product_name: string;
  size: string | null; color: string | null; unit_price: number; quantity: number; line_total: number;
};
export type OrderRow = {
  sale_channel?: "online" | "in_store"; recorded_by?: string | null;
  payment_receipt?: { url: string | null; sender: string | null; reference: string | null; status: string } | null;
  custom_build_id?: string | null;
  completed_at?: string | null;
  fulfillment_stage?: OrderFulfillmentStage;
  fulfillment_method?: "delivery" | "pickup";
  fulfillment_history?: OrderFulfillmentHistoryRow[];
  delivery_proof?: { note: string | null; photo_paths: string[] } | null;
  build_review?: { id: string; status: "pending" | "approved" | "rejected"; rating: number; review_text: string; image_url: string | null; admin_note: string | null; admin_reply: string | null } | null;
  id: string; order_number: string; customer_id: string | null; customer_name: string; customer_email: string | null;
  customer_phone: string | null; shipping_address: string | null; shipping_latitude: number | null; shipping_longitude: number | null;
  subtotal: number; shipping_fee: number; discount: number; total: number; payment_method: PaymentMethod; payment_status: PaymentStatus;
  status: OrderStatus; payment_reference: string | null; notes: string | null; created_at: string; updated_at: string;
  /** Submitted GCash cancellation refund with no admin settlement receipt yet. */
  gcash_refund_pending?: boolean;
  /** Timestamp when the customer submitted their GCash refund destination details. */
  gcash_refund_submitted_at?: string | null;
  /** Indicates the GCash settlement details query failed; the admin page should show an actionable warning. */
  gcash_refund_queue_error?: boolean;
  order_items?: OrderItemRow[]; gcash_payments?: GcashPaymentRow | GcashPaymentRow[] | null;
};
export type GcashPaymentRow = {
  id: string; order_id: string; sender_name: string; phone_number: string; reference_number: string | null;
  screenshot_url: string; status: "pending" | "paid" | "rejected"; rejection_reason: string | null;
  created_at: string; reviewed_at: string | null; reviewed_by: string | null;
};
export type GcashSettingsRow = { id: boolean; qr_code_url: string | null; gcash_number: string | null; updated_at: string };
export type DashboardStats = {
  newOrders: number; processingOrders: number; todaySales: number; lowStockCount: number;
  nextEvent: { id: string; title: string; slug: string; eventDate: string; capacity: number; slotsBooked: number } | null;
  pendingSignups: number; draftEvents: number; outOfStock: number;
};
export type ProductInput = {
  expected_stock?: number; id?: string | null; category_id: string | null; name: string; slug: string; sku: string | null;
  description: string | null; tagline: string[]; specs: string[]; price: number; compare_at_price: number | null; cost: number | null;
  stock: number; status: ProductStatus; is_featured: boolean; is_new_arrival: boolean; sort_order: number;
  images: { url: string; alt: string | null }[];
  variants: { id?: string; expected_stock?: number; options: Record<string, string>; sku: string | null; size: string | null; color: string | null; price: number; stock: number; available: boolean }[];
};
export type CategoryInput = { id?: string | null; name: string; slug: string; description: string | null; sort_order: number; is_active: boolean };
export type EventStatus = "draft" | "published" | "cancelled";
export type EventCategory = "Fun Ride" | "Race" | "Charity Ride" | "Workshop" | "Meetup";
/** One selectable ticket type and its fee for an event. */
export type EventRegistrationCategory = { name: string; price: number; early_bird_price?: number | null };
export type EventRow = {
  id: string; event_code: string; slug: string; title: string; category: string; description: string | null;
  event_date: string; end_date: string | null; location: string; banner_image_url: string | null; price: number;
  registration_categories: EventRegistrationCategory[]; early_bird_enabled?: boolean; early_bird_registration_limit?: number | null; early_bird_deadline?: string | null; early_bird_registrations_used?: number; capacity: number; slots_booked: number; organizer: string | null;
  status: EventStatus; created_at: string; updated_at: string;
};
export type EventAnnouncementRow = { id:string; event_id:string; title:string; message:string; created_at:string };
export type RegistrationPaymentStatus = "pending" | "paid" | "failed" | "refunded" | "rejected";
export type RegistrationStatus = "registered" | "cancelled";
export type EventRegistrationRow = {
  emergency_contact?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  id: string; registration_code: string; event_id: string; customer_id: string; customer_name: string; customer_email: string | null;
  customer_phone: string | null; rider_name: string; plate_number: string | null; category: string | null; amount_paid: number;
  payment_method: "gcash" | "cod"; payment_status: RegistrationPaymentStatus; status: RegistrationStatus;
  proof_screenshot_url: string | null; reference_number?: string | null; payment_sender_name?: string | null;
  attendance_status?: "not_checked_in" | "completed" | null;
  completed_at?: string | null; completed_by?: string | null;
  payment_phone_number?: string | null; rejection_reason: string | null; reviewed_at: string | null; reviewed_by: string | null;
  created_at: string; updated_at: string;
  event?: EventRow | null;
  gcash_refund_pending?: boolean;
  gcash_refund_submitted_at?: string | null;
  gcash_refund_queue_error?: boolean;
};
export type CustomerProfileWithEvents = {
  customer: CustomerRow;
  location: import("@/lib/data/customer/types").CustomerLocation | null;
  orders: OrderRow[];
  registrations: EventRegistrationRow[];
};
export type EventInput = {
  id?: string | null; event_code?: string | null; title: string; slug: string; category: string; description: string | null;
  location: string; organizer: string | null; event_date: string; price: number; capacity: number;
  banner_image_url: string | null; status: EventStatus; registration_categories: EventRegistrationCategory[];
  early_bird_enabled?: boolean; early_bird_registration_limit?: number | null; early_bird_deadline?: string | null;
};


export type CustomerProductReviewSummary = {
  id: string;
  rating: number;
  review_text: string;
  display_name: string;
  image_url: string | null;
  created_at: string;
  admin_reply: string | null;
};
export type CustomerProductOwnReview = {
  id: string;
  order_id: string;
  status: "approved" | "rejected";
  rating: number;
  review_text: string;
  image_url: string | null;
  admin_note: string | null;
  admin_reply: string | null;
};
export type ProductReviewPageData = {
  reviews: CustomerProductReviewSummary[];
  averageRating: number | null;
  reviewCount: number;
  eligibleOrderId: string | null;
  ownReview: CustomerProductOwnReview | null;
};
