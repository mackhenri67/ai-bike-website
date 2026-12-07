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
});

test('My Events glance cards show recent announcements for each registered event', () => {
  const panel = fs.readFileSync('components/customer/AccountPanel.tsx', 'utf8');
  const css = fs.readFileSync('components/customer/AccountPanel.module.css', 'utf8');
  assert.match(panel, /eventAnnouncements\.filter\(announcement=>announcement\.event_id===reg\.event_id\)/);
  assert.match(panel, /Recent announcements/);
  assert.match(panel, /View Event Info/);
  assert.match(css, /\.eventInfoLink\{/);
  assert.match(css, /\.eventGlanceCard\{/);
});
