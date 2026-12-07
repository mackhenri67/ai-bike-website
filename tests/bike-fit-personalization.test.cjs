const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("AI builder exposes optional height and inseam inputs", () => {
  const component = fs.readFileSync("components/customer/CustomBikeBuilder/CustomBikeBuilder.tsx", "utf8");
  assert.match(component, /Height \(cm\)/);
  assert.match(component, /Inseam \(cm\)/);
  assert.match(component, /riderFit: \{ heightCm, inseamCm \}/);
  assert.match(component, /Rider fit starting point/);
});

test("AI builder does not make accessory suggestions part of build personalization", () => {
  const component = fs.readFileSync("components/customer/CustomBikeBuilder/CustomBikeBuilder.tsx", "utf8");
  const route = fs.readFileSync("app/api/bike-recommendation/route.ts", "utf8");
  assert.doesNotMatch(component, /Recommended accessories|aiAccessories|AiAccessorySuggestion/);
  assert.doesNotMatch(route, /getBikeAccessoryProducts|recommendBikeAccessories|bike-accessories/);
});
