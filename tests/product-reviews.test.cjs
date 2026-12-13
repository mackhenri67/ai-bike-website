const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('homepage customer carousel remains exclusive to custom-build reviews', () => {
  const home = fs.readFileSync('app/page.tsx', 'utf8');
  assert.match(home, /listApprovedBuildReviews/);
  assert.match(home, /CustomerReviewsCarousel reviews=\{reviews\}/);
  assert.doesNotMatch(home, /listApprovedProductReviews|getProductReviewPageData|ProductReviews/);
});

test('individual product detail loads its separate product review data', () => {
  const page = fs.readFileSync('app/products/[slug]/page.tsx', 'utf8');
  const detail = fs.readFileSync('components/customer/ProductDetail.tsx', 'utf8');
  assert.match(page, /getProductReviewPageData/);
  assert.match(detail, /<ProductReviews/);
});

test('product review submission requires a completed purchase of that product', () => {
  const action = fs.readFileSync('app/profile/product-review-actions.ts', 'utf8');
  assert.match(action, /eq\("status", "completed"\)/);
  assert.match(action, /eq\("product_id", productId\)/);
  assert.match(action, /customer_product_reviews/);
  assert.match(action, /revalidatePath\("\/profile"\)/);
});

test('My Orders provides individual product ratings on completed product orders', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const profile = fs.readFileSync('lib/data/customer/profile.ts', 'utf8');
  const productReviews = fs.readFileSync('components/customer/ProductReviews.tsx', 'utf8');
  assert.match(panel, /ProductReviewPanel/);
  assert.match(panel, /order\.status === "completed" && !order\.custom_build_id \? items\.filter\(item=>item\.product_id\)/);
  assert.match(panel, /className=\{styles\.orderRateButton\}/);
  assert.match(panel, /item\.product_review\?\.status\s*===\s*"approved"/);
  assert.match(profile, /listCustomerProductReviews\(customerId\)/);
  assert.match(profile, /product_review: item\.product_id \? reviewsByProduct\.get\(item\.product_id\)/);
  assert.match(productReviews, /export function ProductReviewPanel/);
});

test('Submitting a product or custom-build rating closes its matching return/refund option', () => {
  const helper = fs.readFileSync('lib/account-orders.ts', 'utf8');
  const account = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const detailsActions = fs.readFileSync('components/customer/OrderDetailsActions.tsx', 'utf8');
  const migration = fs.readFileSync('supabase/migrations/0060_ratings_close_return_requests.sql', 'utf8');
  assert.match(helper, /getReturnableOrderItems/);
  assert.match(account, /getReturnableOrderItems\(order\.id/);
  assert.match(detailsActions, /getReturnableOrderItems\(order\.id/);
  assert.match(migration, /customer_build_reviews/);
  assert.match(migration, /customer_product_reviews/);
  assert.match(migration, /rating_submitted/);
  assert.match(migration, /A rating has already been submitted for this purchase/);
});

test('event announcements are available only to approved active tickets', () => {
  const helper = fs.readFileSync('lib/account-orders.ts', 'utf8');
  const data = fs.readFileSync('lib/data/customer/events.ts', 'utf8');
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const detail = fs.readFileSync('app/profile/events/[registrationId]/page.tsx', 'utf8');
  assert.match(helper, /registration\.status === "registered" && registration\.payment_status === "paid"/);
  assert.match(data, /\.eq\("status", "registered"\)[\s\S]*?\.eq\("payment_status", "paid"\)/);
  assert.match(panel, /canViewEventAnnouncements\(reg\)/);
  assert.match(panel, /canViewAnnouncements \? <section className=\{styles\.eventAnnouncements\}/);
  assert.match(detail, /canViewAnnouncements\s*\? await listEventAnnouncements/);
  assert.match(detail, /\{canViewAnnouncements \? <section className=\{styles\.contentSection\}/);
});

test('announcement recipients and existing notifications are filtered after ticket cancellation or loss of approval', () => {
  const migration = fs.readFileSync('supabase/migrations/0042_approved_event_announcements_only.sql', 'utf8');
  assert.match(migration, /r\.status = 'registered'[\s\S]*?r\.payment_status = 'paid'/);
  assert.match(migration, /delete from public\.customer_notifications[\s\S]*?notification_type in \('event_announcement', 'event_details_updated'\)/);
  assert.match(migration, /create trigger event_registrations_purge_unapproved_announcement_notifications/);
});


test('My Orders product rating button matches the existing custom-build Rate button', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const css = fs.readFileSync('components/customer/AccountPanel.module.css', 'utf8');
  assert.match(panel, /className=\{styles\.orderRateButton\}/);
  assert.doesNotMatch(panel, /orderProductRateButton/);
  assert.match(css, /\.orderCancelButton,\.orderReturnButton,\.orderRateButton\{/);
  assert.match(css, /\.orderItemReviewRow\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.doesNotMatch(css, /\.orderItemReviewRow\{[^}]*116px/);
});

test('My Orders replaces item detail links with Order ID above Order Date metadata', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  assert.match(panel, /Order ID: \{orderNumber\}/);
  assert.match(panel, /Order Date: \{orderDate\}/);
  assert.doesNotMatch(panel, /View item details/);
  assert.doesNotMatch(panel, /Product page unavailable/);
  assert.match(panel, /orderNumber=\{index===0\?order\.order_number:undefined\}/);
});


test('product Rate controls share the custom-build action strip and exact button styling', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const css = fs.readFileSync('components/customer/AccountPanel.module.css', 'utf8');
  const actionStrip = panel.slice(panel.indexOf('className={styles.orderActionButtons}'), panel.indexOf('className={styles.orderActionButtons}') + 2400);
  assert.match(actionStrip, /className=\{styles\.orderRateButton\}/);
  assert.match(actionStrip, /items\.filter\(item=>item\.product_id\)/);
  assert.doesNotMatch(panel.slice(panel.indexOf('className={styles.orderPreviewItems}'), panel.indexOf('className={styles.orderStatusActions}')), /orderRateButton/);
  assert.match(css, /\.orderCancelButton,\.orderReturnButton,\.orderRateButton\{/);
  assert.match(css, /\.orderItemReviewRow\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.doesNotMatch(css, /\.orderItemReviewRow\{[^}]*116px/);
});


test('product reviews accept optional photos with the custom-build review form styling', () => {
  const ui = fs.readFileSync('components/customer/ProductReviews.tsx', 'utf8');
  const action = fs.readFileSync('app/profile/product-review-actions.ts', 'utf8');
  const css = fs.readFileSync('components/customer/BuildReviewForm.module.css', 'utf8');
  assert.match(ui, /reviewFormStyles\.form/);
  assert.match(ui, /reviewFormStyles\.upload/);
  assert.match(ui, /name="photo"[\\s\\S]*?type="file"/);
  assert.match(ui, /Attach a photo of this product \(optional\)/);
  assert.match(action, /customer-product-reviews/);
  assert.match(action, /5 \* 1024 \* 1024/);
  assert.match(action, /image_path: uploadedPhotoPath/);
  assert.match(css, /\.upload\{/);
});

test('product photos are signed from private storage and shown in submitted reviews', () => {
  const data = fs.readFileSync('lib/data/customer/product-reviews.ts', 'utf8');
  const ui = fs.readFileSync('components/customer/ProductReviews.tsx', 'utf8');
  const migration = fs.readFileSync('supabase/migrations/0043_customer_product_review_photos.sql', 'utf8');
  assert.match(data, /createSignedUrl\(path, 60 \* 60\)/);
  assert.match(data, /image_url: await productReviewImageUrl/);
  assert.match(ui, /review\.image_url/);
  assert.match(ui, /review\.image_url \? <img/);
  assert.match(migration, /add column if not exists image_path text/);
  assert.match(migration, /customer-product-reviews/);
});


test('My Orders product review uses the custom-build review wrapper with no extra outer card', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const css = fs.readFileSync('components/customer/AccountPanel.module.css', 'utf8');
  assert.match(panel, /className=\{styles\.orderBuildReview\} data-stop-order-navigation/);
  assert.doesNotMatch(panel, /orderProductReview/);
  assert.doesNotMatch(css, /\.orderProductReview\{/);
  assert.match(css, /\.orderBuildReview\{/);
  assert.match(css, /\.orderBuildReview :global\(form\)/);
});


test('My Orders product review form appears below the At a Glance status and Rate action strip', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const itemListStart = panel.indexOf('className={styles.orderPreviewItems}');
  const statusStrip = panel.indexOf('className={styles.orderStatusActions}');
  const itemList = panel.slice(itemListStart, statusStrip);
  const actionStripStart = panel.indexOf('className={styles.orderActionButtons}', statusStrip);
  const productPanel = panel.indexOf('className={styles.orderBuildReview} data-stop-order-navigation', actionStripStart);
  assert.doesNotMatch(itemList, /ProductReviewPanel|product-review-/);
  assert.ok(productPanel > actionStripStart, 'product review panel should follow the At a Glance/Rate controls');
  assert.match(panel.slice(productPanel - 120, productPanel + 150), /expandedProductReviews/);
});


test('My Orders hides custom-build rating while an active return/refund request exists', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const buildAction = fs.readFileSync('app/profile/review-actions.ts', 'utf8');
  assert.ok(panel.includes('const hasActiveReturnRequest=returnRatingBlockedOrderIds.includes(order.id)'));
  assert.ok(panel.includes('order.status === "completed" && order.custom_build_id && canRateBuild'));
  assert.ok(panel.includes('order.custom_build_id && canRateBuild && expandedBuildReviews'));
  assert.ok(buildAction.includes('.from("return_requests")'));
  assert.ok(buildAction.includes('.in("status", ["pending", "approved", "return_selected", "received", "refunded"])'));
});

test('My Orders preserves product review drafts and defers automatic refresh while editing', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const ui = fs.readFileSync('components/customer/ProductReviews.tsx', 'utf8');
  assert.match(panel, /activeProductReviewDrafts/);
  assert.match(panel, /refreshOrdersSafely/);
  assert.match(panel, /pendingOrderRefresh/);
  assert.match(panel, /const returnsInitialized = useRef\(false\)/);
  assert.match(panel, /const isInitialLoad=!returnsInitialized\.current/);
  assert.match(panel, /if\(isInitialLoad\)\{setReturnsLoading\(true\);setReturnsError\(null\);\}/);
  assert.match(ui, /value=\{reviewText\}/);
  assert.match(ui, /setPhotoFile\(file\)/);
  assert.match(ui, /data\.set\("photo", photoFile\)/);
  assert.match(ui, /onDraftStateChange\?\.\(true\)/);
});

test('public product review cards display customer photos and LNR admin replies when present', () => {
  const ui = fs.readFileSync('components/customer/ProductReviews.tsx', 'utf8');
  const data = fs.readFileSync('lib/data/customer/product-reviews.ts', 'utf8');
  const publicList = ui.slice(
    ui.indexOf('className={styles.reviewList}'),
    ui.indexOf('className={styles.reviewFormSide}')
  );
  assert.match(data, /image_url: await productReviewImageUrl\(row\.image_path\)/);
  assert.match(data, /admin_reply: row\.admin_reply/);
  assert.match(publicList, /review\.image_url \?/);
  assert.match(publicList, /className=\{styles\.reviewPhoto\}/);
  assert.match(publicList, /review\.admin_reply \?/);
  assert.match(publicList, /Reply from LNR Cycle Center/);
});
