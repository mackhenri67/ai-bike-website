import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

test("customer signup does not request a delivery address or map location", () => {
  const form = read("app/signup/signup-form.tsx");
  const action = read("app/signup/actions.ts");
  assert.doesNotMatch(form, /LocationPicker|Delivery location|locationPending|setStep/);
  assert.match(form, /type="submit"[\s\S]*?Create Account/);
  assert.doesNotMatch(action, /upsertCustomerLocation|formData\.get\("(?:address|latitude|longitude|landmark)"/);
});

test("signup copy tells customers to add an address at product checkout", () => {
  const page = read("app/signup/page.tsx");
  assert.match(page, /Add your delivery address only when you are/);
  assert.match(page, /ready to check out a product/);
});

test("delivery phone field is editable and submitted with delivery details", () => {
  const picker = read("components/customer/LocationPicker.tsx");
  assert.match(picker, /id="delivery-phone"[\s\S]*?name="phone"[\s\S]*?value=\{phone\}[\s\S]*?onChange=/);
  assert.doesNotMatch(picker, /id="delivery-phone"[^>]*readOnly/);
  const action = read("app/location/actions.ts");
  assert.match(action, /formData\.get\("phone"\)/);
  assert.match(action, /updateCustomerProfile\(customer\.id/);
  assert.match(action, /Please enter a valid phone number/);
});
