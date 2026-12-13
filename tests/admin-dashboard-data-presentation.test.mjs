import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("top sellers distinguish retail sales from custom-build component usage", async () => {
  const data = await source("lib/data/admin/business-insights.ts");
  const ui = await source("components/admin/dashboard/BusinessInsights.tsx");

  assert.match(data, /retailQuantitySold/);
  assert.match(data, /customBuildQuantitySold/);
  assert.match(data, /current\.customBuildQuantitySold \+= itemQuantity/);
  assert.match(data, /current\.retailQuantitySold \+= itemQuantity/);
  assert.match(ui, /Included in custom builds/);
  assert.match(ui, /Retail revenue only/);
  assert.match(ui, /in builds/);
  assert.doesNotMatch(ui, /formatPeso\(product\.revenue\)\s*<\/strong>\s*<\/div>\s*<\/div>/);
});

test("inventory insight stock counts use the same persisted stock field as the Products table", async () => {
  const data = await source("lib/data/admin/business-insights.ts");
  const products = await source("components/admin/products/ProductsManager.tsx");

  assert.match(products, /getStockStatus\(product\.stock\)/);
  assert.match(data, /const availableStock = Number\(product\.stock \?\? 0\)/);
  assert.match(data, /getStockStatus\(product\.availableStock\) === "warning"/);
  assert.match(data, /getStockStatus\(product\.availableStock\) === "low"/);
  assert.match(data, /getStockStatus\(product\.availableStock\) === "out"/);
  assert.match(data, /const status = getStockStatus\(product\.availableStock\) \?\? "healthy"/);
});

test("top-seller names can shrink without pushing quantity or revenue out of alignment", async () => {
  const css = await source("components/admin/dashboard/BusinessInsights.module.css");
  const ui = await source("components/admin/dashboard/BusinessInsights.tsx");

  assert.match(ui, /className=\{styles\.productRevenueCell\}/);
  assert.match(css, /\.productTop strong\s*\{[^}]*min-width:\s*0;[^}]*flex:\s*1 1 auto;/s);
  assert.match(css, /\.productRevenueCell\s*\{[^}]*align-items:\s*flex-end;/s);
  assert.match(css, /\.includedRevenue/);
});

test("slow-moving recommendations use correct zero and singular sales grammar", async () => {
  const data = await source("lib/data/admin/business-insights.ts");

  assert.match(data, /recorded no sales/);
  assert.match(data, /" sale" \+ \(product\.quantitySold === 1 \? "" : "s"\)/);
  assert.doesNotMatch(data, /recorded only " \+ product\.quantitySold/);
});

test("recommendation cards use a balanced two-column grid for two or four suggestions", async () => {
  const ui = await source("components/admin/dashboard/BusinessInsights.tsx");
  const css = await source("components/admin/dashboard/BusinessInsights.module.css");

  assert.match(ui, /\[2, 4\]\.includes\(data\.recommendations\.length\)/);
  assert.match(css, /\.recommendationGridTwoColumn\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);\s*\}/);
});


test("admin At a Glance sales card shows today's Manila-day revenue, not lifetime sales", async () => {
  const page = await source("app/admin/(shell)/dashboard/page.tsx");
  const data = await source("lib/data/admin/dashboard.ts");

  assert.match(page, /label: "Today's Sales"/);
  assert.match(page, /value: todaySales === null \? "—" : formatPeso\(todaySales\)/);
  assert.match(page, /const todaySales = stats\?\.todaySales \?\? null/);
  assert.match(page, /Today's orders, labor, and paid event tickets/);
  assert.doesNotMatch(page, /lifetimeOrdersResult|lifetimeTicketsResult|lifetimeSalesCount/);

  assert.match(data, /timeZone: "Asia\/Manila"/);
  assert.match(data, /startOfToday\.toISOString\(\)/);
  assert.match(data, /startOfTomorrow\.toISOString\(\)/);
  assert.match(data, /todayTotalSales/);
});


test("recommended actions remove dashboard section shortcuts and show data errors", async () => {
  const ui = await source("components/admin/dashboard/BusinessInsights.tsx");
  const css = await source("components/admin/dashboard/BusinessInsights.module.css");

  assert.doesNotMatch(ui, /Review priority actions|Review business insights|recommendationEmptyActions/);
  assert.doesNotMatch(css, /recommendationEmptyActions/);
  assert.match(ui, /data\.error \? \(/);
  assert.match(ui, /role="alert"/);
  assert.match(ui, /data\.error \? "Unavailable"/);
  assert.match(ui, /data\.recommendations\.map/);
});

test("recommendations provide management guidance when no decline threshold is crossed", async () => {
  const data = await source("lib/data/admin/business-insights.ts");

  assert.match(data, /if \(!recommendations\.some\(\(item\) => item\.category === "Sales"\)\)/);
  assert.match(data, /sales-activity-review/);
  assert.match(data, /sales-new-activity/);
  assert.match(data, /sales-momentum-opportunity/);
  assert.match(data, /event-promotion-opportunity/);
  assert.match(data, /event-engagement-opportunity/);
  assert.match(data, /recommendations: recommendations\.slice\(0, 6\)/);
});
