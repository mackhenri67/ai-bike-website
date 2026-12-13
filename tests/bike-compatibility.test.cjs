const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function moduleFrom(file, dependencies = {}) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, {
    exports,
    require: (id) => {
      if (id in dependencies) return dependencies[id];
      throw new Error("Unexpected dependency: " + id);
    },
    Map,
    Set,
    Object,
    JSON,
    Math,
    RegExp,
    Number,
    String,
  }, { filename: file });
  return exports;
}

const productOptions = moduleFrom("lib/product-options.ts");
const builderOptions = moduleFrom("lib/builder-options.ts", {
  "@/lib/product-options": productOptions,
});
const bikeIntent = moduleFrom("lib/bike-intent.ts");
const compatibility = moduleFrom("lib/bike-compatibility.ts", {
  "@/lib/product-options": productOptions,
  "@/lib/builder-options": builderOptions,
  "@/lib/bike-intent": bikeIntent,
});

function product(id, name, specs = [], extra = {}) {
  return {
    id,
    name,
    slug: id,
    description: null,
    specs,
    price: 1000,
    compareAtPrice: null,
    stock: 5,
    catalogueStock: 5,
    image: null,
    variants: [],
    ...extra,
  };
}

function completeSteps(frameSpecs, stemSpecs) {
  return [
    {
      stepNumber: 1,
      name: "Frameset",
      axes: [],
      products: [
        product("frame-ai-choice", "Trail Frameset", [
          "Seatpost diameter: 27.2mm",
          "Steerer tube diameter: 1-1/8 inch",
          "Wheel size: 29 inch",
          "Front axle: 15x110mm",
          "Rear axle: 12x148mm",
          "Max tire clearance: 2.4 in",
          "Bottom bracket: BSA",
          "Brake mount: Post Mount",
        ]),
        product("frame-compatible", "Trail Frameset compatible", frameSpecs),
      ],
    },
    {
      stepNumber: 2,
      name: "Handlebar",
      axes: [],
      products: [product("bar", "Drop bar handlebar", ["Handlebar type: Drop bar", "Clamp diameter: 31.8mm"])],
    },
    {
      stepNumber: 3,
      name: "Bar Tape / Grips",
      axes: [],
      products: [product("tape", "Road bar tape", ["Accessory type: Bar tape"])],
    },
    {
      stepNumber: 4,
      name: "Stem",
      axes: [],
      products: [
        product("stem-ai-choice", "Trail stem", [
          "Handlebar clamp diameter: 35mm",
          "Steerer tube size: 1-1/8 inch",
        ]),
        product("stem-compatible", "Trail stem compatible", stemSpecs),
      ],
    },
    {
      stepNumber: 5,
      name: "Seatpost",
      axes: [],
      products: [product("seatpost", "Seatpost", ["Seatpost diameter: 30.9mm", "Seatpost clamp rail: 7x7"])],
    },
    {
      stepNumber: 6,
      name: "Saddle",
      axes: [],
      products: [product("saddle", "Comfort saddle", ["Saddle rail: 7x7"])],
    },
    {
      stepNumber: 7,
      name: "Wheelset",
      axes: [],
      products: [product("wheelset", "29 inch wheelset", [
        "Wheel size: 29 inch",
        "Front axle: 15x110mm",
        "Rear axle: 12x148mm",
        "Freehub body: Shimano HG",
      ])],
    },
    {
      stepNumber: 8,
      name: "Tires",
      axes: [],
      products: [product("tires", "29 x 2.25 tires", ["Tire size: 29x2.25"])],
    },
    {
      stepNumber: 9,
      name: "Groupset",
      axes: [],
      products: [product("groupset", "Complete groupset", [
        "Freehub compatibility: Shimano HG",
        "Bottom bracket: BSA",
        "Brake mount: Post Mount",
        "Pedal thread: 9/16",
      ])],
    },
    {
      stepNumber: 10,
      name: "Pedals",
      axes: [],
      products: [product("pedals", "Platform pedals", ["Pedal thread: 9/16"])],
    },
  ];
}

const matchingFrameSpecs = [
  "Seatpost diameter: 30.9mm",
  "Steerer tube diameter: 1-1/8 inch",
  "Wheel size: 29 inch",
  "Front axle: 15x110mm",
  "Rear axle: 12x148mm",
  "Max tire clearance: 2.4 in",
  "Bottom bracket: BSA",
  "Brake mount: Post Mount",
];
const matchingStemSpecs = [
  "Handlebar clamp diameter: 31.8mm",
  "Steerer tube size: 1-1/8 inch",
];

function preferredSelections() {
  const preferred = new Map();
  preferred.set(1, { productId: "frame-ai-choice", variantOptions: {}, reason: "AI frame choice." });
  preferred.set(2, { productId: "bar", variantOptions: {}, reason: "AI handlebar choice." });
  preferred.set(3, { productId: "tape", variantOptions: {}, reason: "AI tape choice." });
  preferred.set(4, { productId: "stem-ai-choice", variantOptions: {}, reason: "AI stem choice." });
  preferred.set(5, { productId: "seatpost", variantOptions: {}, reason: "AI seatpost choice." });
  preferred.set(6, { productId: "saddle", variantOptions: {}, reason: "AI saddle choice." });
  preferred.set(7, { productId: "wheelset", variantOptions: {}, reason: "AI wheel choice." });
  preferred.set(8, { productId: "tires", variantOptions: {}, reason: "AI tire choice." });
  preferred.set(9, { productId: "groupset", variantOptions: {}, reason: "AI groupset choice." });
  preferred.set(10, { productId: "pedals", variantOptions: {}, reason: "AI pedal choice." });
  return preferred;
}

test("compatibility resolver swaps conflicting AI picks for matching in-stock alternatives", () => {
  const result = compatibility.resolveCompatibleBikeBuild(
    completeSteps(matchingFrameSpecs, matchingStemSpecs),
    preferredSelections(),
    "Comfortable trail bike for weekend rides",
    null,
  );
  assert.ok(result);
  assert.equal(result.selections.find((item) => item.stepNumber === 1).product.id, "frame-compatible");
  assert.equal(result.selections.find((item) => item.stepNumber === 4).product.id, "stem-compatible");
  assert.equal(result.compatibility.status, "compatible");
  assert.equal(result.compatibility.conflicts, 0);
  assert.ok(result.compatibility.matches >= 8);
});

test("when no fully compatible alternative exists, resolver returns the closest complete build and reports conflicts", () => {
  const steps = completeSteps(matchingFrameSpecs, matchingStemSpecs);
  steps[0].products = [steps[0].products[0]];
  steps[3].products = [steps[3].products[0]];
  const result = compatibility.resolveCompatibleBikeBuild(
    steps,
    preferredSelections(),
    "Comfortable trail bike for weekend rides",
    null,
  );
  assert.ok(result);
  assert.equal(result.selections.length, 10);
  assert.equal(result.compatibility.status, "best_match");
  assert.ok(result.compatibility.conflicts > 0);
  assert.match(result.compatibility.notice, /closest complete build/i);
});

test("missing technical specification is reported as unverified, not declared compatible", () => {
  const steps = completeSteps([], []);
  steps[0].products = [product("frame-only-name", "Trail Frameset")];
  steps[3].products = [product("stem-only-name", "Stem")];
  const result = compatibility.resolveCompatibleBikeBuild(
    steps,
    preferredSelections(),
    "Comfortable trail bike",
    null,
  );
  assert.ok(result);
  assert.equal(result.compatibility.status, "unverified");
  assert.ok(result.compatibility.unknowns > 0);
  assert.match(result.compatibility.notice, /could not be verified/i);
});

test("height-based frame sizing keeps only available variants", () => {
  const steps = completeSteps(matchingFrameSpecs, matchingStemSpecs);
  const frame = steps[0].products[1];
  frame.variants = [
    { id: "frame-small", size: "Small", color: null, options: { Size: "Small" }, price: 1000, stock: 0, available: true },
    { id: "frame-xs", size: "XS", color: null, options: { Size: "XS" }, price: 1000, stock: 2, available: true },
    { id: "frame-medium", size: "Medium", color: null, options: { Size: "Medium" }, price: 1000, stock: 2, available: true },
  ];
  frame.stock = 4;
  const preferred = preferredSelections();
  preferred.set(1, { productId: "frame-compatible", variantOptions: {}, reason: "AI frame choice." });
  const result = compatibility.resolveCompatibleBikeBuild(
    steps,
    preferred,
    "I am 4'11 and want a comfortable trail bike",
    null,
  );
  assert.ok(result);
  assert.equal(result.selections.find((item) => item.stepNumber === 1).axisValues.Size, "XS");
});


test("open-ended surprise me is balanced, all-round, and never silently becomes cheapest", () => {
  const intent = bikeIntent.inferBikeIntent("Surprise me", {
    ridingStyle: "unspecified",
    priorities: ["value"],
    selectionMode: "economy",
    pricePreference: "lowest_cost",
  });
  assert.equal(intent.ridingStyle, "all_round");
  assert.equal(intent.selectionMode, "balanced");
  assert.equal(intent.pricePreference, "none");
  assert.ok(!intent.priorities.includes("value"));
});

test("natural-language riding goals become structured intent", () => {
  const intent = bikeIntent.inferBikeIntent(
    "I need a lightweight mountain bike for cross-country racing, with durable parts for wet trails",
    { ridingStyle: "unspecified", priorities: [], selectionMode: "balanced", pricePreference: "none" },
  );
  assert.equal(intent.ridingStyle, "mountain");
  assert.ok(intent.priorities.includes("lightweight"));
  assert.ok(intent.priorities.includes("performance"));
  assert.ok(intent.priorities.includes("durability"));
  assert.ok(intent.priorities.includes("wet_weather"));
});

test("balanced surprise recommendations do not default to the cheapest item in each category", () => {
  const steps = [{
    stepNumber: 1,
    name: "Frameset",
    axes: [],
    products: [
      product("surprise-cheapest", "Basic Frameset", [], { price: 1000 }),
      product("surprise-middle", "All-round Frameset", [], { price: 5000 }),
      product("surprise-expensive", "Premium Frameset", [], { price: 10000 }),
    ],
  }];
  const preferred = new Map([[1, {
    productId: "surprise-cheapest",
    variantOptions: {},
    reason: "Model's first suggestion",
  }]]);
  const intent = bikeIntent.inferBikeIntent("Surprise me", {
    ridingStyle: "unspecified",
    priorities: [],
    selectionMode: "balanced",
    pricePreference: "none",
  });
  const result = compatibility.resolveCompatibleBikeBuild(
    steps,
    preferred,
    "Surprise me",
    null,
    null,
    intent,
  );
  assert.ok(result);
  assert.equal(result.selections[0].product.id, "surprise-middle");
});


test("prompt budgets are parsed as PHP amounts and natural-language value requests stay distinct from cheapest", () => {
  assert.equal(bikeIntent.extractPromptBudget("Build a commuter bike under PHP 75,000"), 75000);
  assert.equal(bikeIntent.extractPromptBudget("My budget is around ₱90k"), 90000);
  assert.equal(bikeIntent.extractPromptBudget("Use a PHP 50,000 budget"), 50000);

  const valueIntent = bikeIntent.inferBikeIntent(
    "I want the best value for money for everyday rides",
    { ridingStyle: "commuting", priorities: [], selectionMode: "balanced", pricePreference: "none" },
  );
  assert.equal(valueIntent.pricePreference, "best_value");
  assert.equal(valueIntent.selectionMode, "value");
});

test("best value is not forced to the lowest-priced product", () => {
  const products = [
    product("value-cheap", "Basic commuter frame", [], { price: 1000 }),
    product("value-middle", "Reliable commuter frame", [], { price: 5000 }),
    product("value-premium", "Premium commuter frame", [], { price: 10000 }),
  ];
  const steps = [{ stepNumber: 1, name: "Frameset", axes: [], products }];
  const intent = bikeIntent.inferBikeIntent(
    "Choose the best value commuter build",
    { ridingStyle: "commuting", priorities: ["value"], selectionMode: "value", pricePreference: "best_value" },
  );
  const preferred = new Map([[1, {
    productId: "value-cheap",
    variantOptions: {},
    reason: "Model preferred the low-priced frame",
  }]]);
  const result = compatibility.resolveCompatibleBikeBuild(
    steps, preferred, "Choose the best value commuter build", null, null, intent,
  );
  assert.ok(result);
  assert.equal(result.selections[0].product.id, "value-middle");
});


test("a numeric budget ceiling does not become a cheapest or best-value instruction", () => {
  const intent = bikeIntent.inferBikeIntent("Build a road bike under PHP 90,000", {
    ridingStyle: "road",
    priorities: ["value"],
    selectionMode: "economy",
    pricePreference: "lowest_cost",
  });
  assert.equal(intent.ridingStyle, "road");
  assert.equal(intent.pricePreference, "none");
  assert.equal(intent.selectionMode, "balanced");
  assert.ok(!intent.priorities.includes("value"));
});


test("inseam can refine height-based frame sizing by one size when leg proportions are notably shorter", () => {
  const step = {
    stepNumber: 1,
    name: "Frameset",
    axes: [{ label: "Size", options: ["XS", "Small", "Medium", "Large", "XL"] }],
    products: [product("fit-frame", "Fit test frame")],
  };
  const preferred = new Map([[1, {
    productId: "fit-frame",
    variantOptions: {},
    reason: "Preferred frame",
  }]]);
  const intent = bikeIntent.inferBikeIntent("Road bicycle");
  const result = compatibility.resolveCompatibleBikeBuild(
    [step], preferred, "Road bicycle", null, null, intent,
    { heightCm: 170, inseamCm: 70 },
  );
  assert.ok(result);
  assert.equal(result.selections[0].axisValues.Size, "Medium");
});

test("inseam can refine height-based frame sizing by one size when leg proportions are notably longer", () => {
  const step = {
    stepNumber: 1,
    name: "Frameset",
    axes: [{ label: "Size", options: ["XS", "Small", "Medium", "Large", "XL"] }],
    products: [product("fit-frame-long", "Fit test frame")],
  };
  const preferred = new Map([[1, {
    productId: "fit-frame-long",
    variantOptions: {},
    reason: "Preferred frame",
  }]]);
  const intent = bikeIntent.inferBikeIntent("Road bicycle");
  const result = compatibility.resolveCompatibleBikeBuild(
    [step], preferred, "Road bicycle", null, null, intent,
    { heightCm: 170, inseamCm: 85 },
  );
  assert.ok(result);
  assert.equal(result.selections[0].axisValues.Size, "XL");
});


test("natural-language rider style recognizes commuting and recreational use", () => {
  assert.equal(bikeIntent.inferBikeIntent("I ride to work every weekday").ridingStyle, "commuting");
  assert.equal(bikeIntent.inferBikeIntent("I want a recreational bike for weekends").ridingStyle, "casual");
  assert.equal(bikeIntent.inferBikeIntent("I want a gravel bike for bikepacking").ridingStyle, "gravel");
});

test("rider fit parser accepts feet/inches, centimetres, and inseam measurements", () => {
  assert.ok(Math.abs(bikeIntent.parseRiderHeightCm("I'm 4'11\"") - 149.86) < 0.01);
  assert.equal(bikeIntent.parseRiderHeightCm("170 cm tall"), 170);
  assert.ok(Math.abs(bikeIntent.parseRiderInseamCm("inseam is 29 inches") - 73.66) < 0.01);
  assert.equal(bikeIntent.parseRiderInseamCm("inside leg: 80 cm"), 80);
});

test("explicit fit form values take precedence over measurements parsed from the prompt", () => {
  const fit = bikeIntent.resolveBikeRiderFit("I am 165 cm tall; inseam 75 cm", {
    heightCm: 178,
    inseamCm: 84,
  });
  assert.deepEqual({ ...fit }, { heightCm: 178, inseamCm: 84 });
});


test("refinement prompts extract a newly requested target total without confusing component dimensions for prices", () => {
  assert.equal(
    bikeIntent.extractRefinementTargetBudget("Lower the build total from PHP 350,000 to ₱300,000"),
    300000,
  );
  assert.equal(
    bikeIntent.extractRefinementTargetBudget("Please target a budget of 300k"),
    300000,
  );
  assert.equal(
    bikeIntent.extractRefinementTargetBudget("Bring the total down to PHP 285k"),
    285000,
  );
  assert.equal(
    bikeIntent.extractRefinementTargetBudget("Change the stem to 19 inches"),
    null,
  );
});

test("target budget resolver finds a cheaper complete build within the ceiling or the nearest lower-cost complete option", () => {
  const steps = [{
    stepNumber: 1,
    name: "Frameset",
    axes: [],
    products: [
      product("target-premium", "Premium Frameset", [], { price: 350000 }),
      product("target-mid", "Trail Frameset", [], { price: 320000 }),
      product("target-value", "Value Frameset", [], { price: 290000 }),
    ],
  }];
  const preferred = new Map([[1, {
    productId: "target-premium",
    variantOptions: {},
    reason: "Current selection",
  }]]);
  const intent = bikeIntent.inferBikeIntent("Mountain trail riding with durable components");

  const withinTarget = compatibility.resolveCompatibleBikeBuild(
    steps, preferred, "Mountain trail riding", 30000000, "cheapest", intent, null, new Set(), true,
  );
  assert.ok(withinTarget);
  assert.equal(withinTarget.totalCents, 29000000);
  assert.equal(withinTarget.selections[0].product.id, "target-value");

  const noFitUnderTarget = compatibility.resolveCompatibleBikeBuild(
    steps, preferred, "Mountain trail riding", 28000000, "cheapest", intent, null, new Set(), true,
  );
  assert.equal(noFitUnderTarget, null);

  const closestAvailableAboveTarget = compatibility.resolveCompatibleBikeBuild(
    steps, preferred, "Mountain trail riding", null, "cheapest", intent, null, new Set(), true,
  );
  assert.ok(closestAvailableAboveTarget);
  assert.equal(closestAvailableAboveTarget.totalCents, 29000000);
  assert.equal(closestAvailableAboveTarget.selections[0].product.id, "target-value");
});
