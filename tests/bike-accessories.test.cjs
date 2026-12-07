const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function compile(path, dependencies = {}) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, {
    module,
    exports: module.exports,
    require: (id) => {
      if (id in dependencies) return dependencies[id];
      throw new Error("Unexpected dependency: " + id);
    },
    Set,
    Array,
    Math,
    Object,
    RegExp,
    String,
    Number,
  }, { filename: path });
  return module.exports;
}

const intent = compile("lib/bike-intent.ts");
const accessories = compile("lib/bike-accessories.ts", {
  "@/lib/bike-intent": intent,
});

const catalogue = [
  { id: "commuter-helmet", name: "Everyday Commuter Helmet", slug: "everyday-helmet", description: "Helmet for city commuting", specs: [], price: 1200, stock: 5, image: null },
  { id: "full-face-helmet", name: "Downhill Full Face Helmet", slug: "downhill-helmet", description: "Full-face helmet for downhill and BMX riding", specs: [], price: 3500, stock: 2, image: null },
  { id: "bike-lights", name: "Front and Rear LED Bike Lights", slug: "bike-lights", description: "LED safety lights for night cycling", specs: [], price: 900, stock: 4, image: null },
  { id: "bike-lock", name: "Surelock Cable Bike Lock", slug: "bike-lock", description: "Combination lock for bicycle security", specs: [], price: 500, stock: 6, image: null },
  { id: "rain-cover", name: "Waterproof Rain Shoe Cover", slug: "rain-cover", description: "Waterproof shoe covers for rainy rides", specs: [], price: 800, stock: 3, image: null },
  { id: "empty-tire-pump", name: "Compact Bike Pump", slug: "bike-pump", description: "Compact tyre pump", specs: [], price: 450, stock: 0, image: null },
];

test("commuting requests prioritize stocked helmets, lights and locks", () => {
  const riderPrompt = "Daily commuting in the city, rainy weather, I need lights and a lock";
  const riderIntent = intent.inferBikeIntent(riderPrompt);
  const result = accessories.recommendBikeAccessories(catalogue, riderIntent, riderPrompt);
  const ids = result.map((entry) => entry.product.id);
  assert.ok(ids.includes("commuter-helmet"));
  assert.ok(ids.includes("bike-lights"));
  assert.ok(ids.includes("bike-lock"));
  assert.ok(!ids.includes("empty-tire-pump"));
  assert.ok(result.some((entry) => entry.category === "rain-gear"));
});

test("downhill intent prefers a stocked full-face helmet over a casual helmet", () => {
  const riderPrompt = "Downhill riding on steep trails";
  const riderIntent = intent.inferBikeIntent(riderPrompt);
  const result = accessories.recommendBikeAccessories(catalogue, riderIntent, riderPrompt);
  assert.equal(result[0].product.id, "full-face-helmet");
});

test("accessories the rider already owns or does not need are excluded", () => {
  const riderPrompt = "Daily commuting. I already have a helmet and don't need a lock.";
  const riderIntent = intent.inferBikeIntent(riderPrompt);
  const result = accessories.recommendBikeAccessories(catalogue, riderIntent, riderPrompt);
  assert.ok(!result.some((entry) => entry.category === "helmet"));
  assert.ok(!result.some((entry) => entry.category === "lock"));
});

test("empty accessory inventory produces no invented products", () => {
  const result = accessories.recommendBikeAccessories([], intent.inferBikeIntent("Road riding"), "Road riding");
  assert.deepEqual(result, []);
});
