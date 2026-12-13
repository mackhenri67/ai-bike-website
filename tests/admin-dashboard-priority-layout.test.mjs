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


test("admin at-a-glance keeps its five cards in the intended order and separate color roles", async () => {
  const dashboard = await source("app/admin/(shell)/dashboard/page.tsx");
  const dashboardCss = await source("app/admin/(shell)/dashboard/page.module.css");
  const newOrdersCss = await source("components/admin/dashboard/NewOrdersStatCard.module.css");
  const revenueCss = await source("components/admin/dashboard/RevenueAnalytics.module.css");

  const positions = [
    dashboard.indexOf('label: "Total Sales"'),
    dashboard.indexOf('label: "New Sign Ups"'),
    dashboard.indexOf('label: "Returns / Refunds"'),
    dashboard.indexOf('label: "Products / Low Stock"'),
  ];
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);

  const newOrdersCard = dashboard.indexOf("<NewOrdersStatCard initialCount=");
  const followingCards = dashboard.indexOf("{overviewCards.map((card) => (", newOrdersCard);
  assert.ok(newOrdersCard >= 0 && followingCards > newOrdersCard);
  assert.match(dashboard, /className=\{\`\$\{styles\.card\} \$\{card\.toneClass\}\`\}/);

  assert.match(newOrdersCss, /\.card\{border-color:#d8e5f3;border-top-color:#4d83c4;background:#fbfdff\}/);
  assert.match(dashboardCss, /\.salesCard\s*\{[\s\S]*?background: linear-gradient\(135deg, #f0d15c 0%, #e5c034 100%\)/);
  assert.match(dashboardCss, /\.inventoryCard\{[^}]*background:#fffdf8/);
  assert.match(revenueCss, /\.analytics\{border-top:3px solid #368553\}/);
});
