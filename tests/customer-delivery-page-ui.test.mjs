import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

test("delivery details uses a dedicated responsive page layout", () => {
  const page = read("app/location/page.tsx");
  const form = read("app/location/location-form.tsx");
  const css = read("app/location/page.module.css");
  assert.match(page, /from "\.\/page\.module\.css"/);
  assert.match(page, /Back to checkout/);
  assert.match(page, /Back to profile/);
  assert.match(form, /className=\{styles\.formFooter\}/);
  assert.match(form, /Save Delivery Details/);
  assert.match(css, /max-width: 1180px/);
  assert.match(css, /@media \(max-width: 700px\)/);
});

test("delivery location retains map, address, landmark, and editable contact workflows", () => {
  const picker = read("components/customer/LocationPicker.tsx");
  const css = read("components/customer/LocationPicker.module.css");
  assert.match(picker, /Use my current location/);
  assert.match(picker, /findAddress/);
  assert.match(picker, /mapHostRef/);
  assert.match(picker, /name="address"/);
  assert.match(picker, /name="landmark"/);
  assert.match(picker, /name="phone"/);
  assert.match(picker, /onChange=\{\(event\) => setPhone/);
  assert.match(picker, /Complete delivery address/);
  assert.match(css, /grid-template-columns: minmax\(0, 1\.08fr\) minmax\(340px, 0\.92fr\)/);
  assert.match(css, /@media \(max-width: 900px\)/);
});
