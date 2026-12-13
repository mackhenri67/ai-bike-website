import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("staff can open a read-only Products catalogue but admin-only mutation guards remain", async () => {
  const page = await source("app/admin/(shell)/products/page.tsx");
  const manager = await source("components/admin/products/ProductsManager.tsx");
  const actions = await source("app/admin/(shell)/products/actions.ts");

  assert.match(page, /requireAdminOrStaff\(\)/);
  assert.match(page, /const staffView = isStaff\(user\)/);
  assert.match(page, /product\.status === "active"/);
  assert.match(page, /readOnly=\{staffView\}/);
  assert.match(manager, /readOnly \? "Product Catalogue" : "Product Inventory"/);
  assert.match(manager, /!readOnly/);
  assert.match(actions, /await requireAdmin\(\)/);
});

test("staff navigation includes Products and no longer exposes a duplicate Inventory link", async () => {
  const sidebar = await source("components/admin/AdminSidebar.tsx");
  const dashboard = await source("app/admin/(shell)/dashboard/page.tsx");
  const legacyRoute = await source("app/admin/(shell)/inventory/page.tsx");

  assert.match(sidebar, /NAV_ITEMS\[3\]/);
  assert.match(sidebar, /label: "Operations"/);
  assert.doesNotMatch(sidebar, /href: "\/admin\/inventory"/);
  assert.match(dashboard, /Product catalogue/);
  assert.match(dashboard, /href="\/admin\/products"/);
  assert.match(legacyRoute, /redirect\("\/admin\/products"\)/);
});

test("admin settings are grouped into payments, storefront, and administrator-account sections", async () => {
  const page = await source("app/admin/(shell)/settings/page.tsx");
  const forms = await source("app/admin/(shell)/settings/security-shipping-forms.tsx");

  assert.match(page, /id="settings-payments"/);
  assert.match(page, /id="settings-storefront"/);
  assert.match(page, /id="settings-account"/);
  assert.match(page, /<ShippingFeeForm/);
  assert.match(page, /<AdminPasswordForm/);
  assert.match(forms, /export function ShippingFeeForm/);
  assert.match(forms, /export function AdminPasswordForm/);
});
