import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("admin dashboard presents action priorities before reporting and trends", async () => {
  const dashboard = await source("app/admin/(shell)/dashboard/page.tsx");
  const positions = [
    dashboard.indexOf('className={styles.overviewSection}'),
    dashboard.indexOf('className={styles.operationsSection}'),
    dashboard.indexOf('<BusinessInsights data={businessInsights} />'),
    dashboard.indexOf('<RevenueAnalytics'),
    dashboard.indexOf('<BusinessRecommendations data={businessInsights} />'),
  ];
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(dashboard, /<h2 className={styles.sectionHeading}>Priority actions<\/h2>/);
});

test("priority queue surfaces order, payment, refund, event, and stock follow-ups", async () => {
  const dashboard = await source("app/admin/(shell)/dashboard/page.tsx");
  const queue = [
    dashboard.indexOf('label: "New orders"'),
    dashboard.indexOf('label: "GCash verification"'),
    dashboard.indexOf('label: "Returns / refunds"'),
    dashboard.indexOf('label: "Event payment review"'),
    dashboard.indexOf('label: "Event questions"'),
    dashboard.indexOf('label: "Stock alerts"'),
    dashboard.indexOf('label: "Draft events"'),
  ];
  assert.ok(queue.every((position) => position >= 0));
  assert.deepEqual([...queue].sort((a, b) => a - b), queue);
  assert.match(dashboard, /task\.count === null/);
  assert.match(dashboard, /styles\.attentionNeutral/);
  assert.match(dashboard, /styles\.attentionWarning/);
});

test("inventory replenishment appears before lower-priority product movement reporting", async () => {
  const insights = await source("components/admin/dashboard/BusinessInsights.tsx");
  const stockCounts = insights.indexOf('className={styles.stockAlertGrid}');
  const replenishment = insights.indexOf('className={styles.restockSection}');
  const topSellers = insights.indexOf('{data.products.length ? (');
  const slowMoving = insights.indexOf('{data.slowMoving.length ? (');

  assert.ok(stockCounts >= 0 && replenishment > stockCounts);
  assert.ok(topSellers > replenishment);
  assert.ok(slowMoving > topSellers);
  assert.match(insights, /\.slice\(0, 5\)/);
  assert.match(insights, /<details className={styles.secondaryDetails}>/);
});
