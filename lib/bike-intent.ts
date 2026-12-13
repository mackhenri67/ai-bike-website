export const BIKE_RIDING_STYLES = [
  "road", "mountain", "gravel", "commuting", "touring", "racing",
  "downhill", "trail", "fitness", "casual", "all_round", "unspecified",
] as const;
export const BIKE_BUILD_PRIORITIES = [
  "comfort", "performance", "durability", "lightweight", "versatility",
  "style", "wet_weather", "low_maintenance", "value",
] as const;
export const BIKE_SELECTION_MODES = [
  "balanced", "economy", "value", "performance", "comfort",
  "durability", "lightweight", "versatile", "style", "premium",
] as const;
export const BIKE_PRICE_PREFERENCES = ["none", "lowest_cost", "best_value", "premium"] as const;

export type BikeRidingStyle = (typeof BIKE_RIDING_STYLES)[number];
export type BikeBuildPriority = (typeof BIKE_BUILD_PRIORITIES)[number];
export type BikeSelectionMode = (typeof BIKE_SELECTION_MODES)[number];
export type BikePricePreference = (typeof BIKE_PRICE_PREFERENCES)[number];
export type BikeBuildIntent = {
  ridingStyle: BikeRidingStyle;
  priorities: BikeBuildPriority[];
  selectionMode: BikeSelectionMode;
  pricePreference: BikePricePreference;
};

function isOneOf<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === "string" && choices.includes(value as T);
}
function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}
function explicitStyle(text: string): BikeRidingStyle | null {
  if (hasAny(text, [/\bdownhill\b/, /\bdh\b/])) return "downhill";
  if (hasAny(text, [/\benduro\b/, /\btrail\b/, /\bmountain\b/, /\bmtb\b/, /\bcross[- ]country\b/, /\bxc\b/])) return "mountain";
  if (hasAny(text, [/\bgravel\b/, /\bbikepacking\b/])) return "gravel";
  if (hasAny(text, [/\broad bike\b/, /\broad bicycle\b/, /\broad cycling\b/, /\broad riding\b/])) return "road";
  if (hasAny(text, [
    /\bcommut(?:e|er|ing)\b/,
    /\bcommute to work\b/,
    /\bdaily ride to work\b/,
    /\b(?:ride|riding|cycle|cycling|bike|bicycle) to work\b/,
    /\bwork commute\b/,
    /\bcity\b/,
    /\burban\b/,
  ])) return "commuting";
  if (hasAny(text, [/\bracing\b/, /\brace\b/, /\btime trial\b/, /\btriathlon\b/])) return "racing";
  if (hasAny(text, [/\btouring\b/, /\blong[- ]distance\b/])) return "touring";
  if (hasAny(text, [/\bfitness\b/, /\bexercise\b/, /\btraining\b/])) return "fitness";
  if (hasAny(text, [/\bcasual\b/, /\bleisure\b/, /\brecreational?\b/, /\brecreation\b/, /\bweekend ride\b/])) return "casual";
  return null;
}
function explicitPriorities(text: string): BikeBuildPriority[] {
  const result: BikeBuildPriority[] = [];
  if (hasAny(text, [/\bcomfort(?:able)?\b/, /\bergonomic\b/, /\blong rides?\b/])) result.push("comfort");
  if (hasAny(text, [/\bperformance\b/, /\bspeed\b/, /\bfaster\b/, /\bracing\b/, /\brace[- ]ready\b/])) result.push("performance");
  if (hasAny(text, [/\bdurable\b/, /\bdurability\b/, /\breliable\b/, /\blong[- ]lasting\b/, /\btough\b/])) result.push("durability");
  if (hasAny(text, [/\blightweight\b/, /\blight weight\b/, /\blightest\b/, /\bweight[- ]saving\b/])) result.push("lightweight");
  if (hasAny(text, [/\bversatile\b/, /\ball[- ]round\b/, /\bmulti[- ]purpose\b/])) result.push("versatility");
  if (hasAny(text, [/\bstyle\b/, /\blooks?\b/, /\baesthetic\b/, /\bappearance\b/])) result.push("style");
  if (hasAny(text, [/\brain\b/, /\bwet\b/, /\bwet weather\b/, /\bwet conditions\b/, /\ball[- ]weather\b/])) result.push("wet_weather");
  if (hasAny(text, [/\blow[- ]maintenance\b/, /\beasy to maintain\b/, /\bless maintenance\b/])) result.push("low_maintenance");
  if (hasAny(text, [/\bbest value\b/, /\bvalue for money\b/, /\bworth the money\b/])) result.push("value");
  return result;
}
function explicitPrice(text: string): BikePricePreference | null {
  if (hasAny(text, [
    /\bcheapest\b/, /\bcheap\b/, /\bas cheap as possible\b/,
    /\blow[- ]cost\b/, /\blowest[- ]priced\b/, /\blowest price\b/,
    /\bleast expensive\b/, /\bminimi[sz]e cost\b/,
  ])) return "lowest_cost";
  if (hasAny(text, [
    /\bbest[- ]value\b/, /\bvalue for money\b/, /\bbudget[- ]friendly\b/,
    /\bon a tight budget\b/, /\baffordable\b/, /\bcost[- ]effective\b/,
  ])) return "best_value";
  if (hasAny(text, [
    /\bpremium\b/, /\bhigh[- ]end\b/, /\btop[- ]tier\b/,
    /\bbest components? regardless of price\b/, /\bmoney is no object\b/,
  ])) return "premium";
  return null;
}

export function extractPromptBudget(prompt: string): number | null {
  const text = prompt.toLowerCase().replace(/,/g, "");
  const patterns = [
    /\bbudget(?:\s+(?:of|is|around|about|approximately|approx\.?|up to|under))?\s*(?:₱|php|p)?\s*(\d+(?:\.\d+)?)\s*(k|m)?\b/i,
    /\b(?:under|below|up to|within|max(?:imum)?)\s*(?:₱|php|p)?\s*(\d{4,}(?:\.\d+)?)\s*(k|m)?\b/i,
    /(?:₱|php|p)\s*(\d+(?:\.\d+)?)\s*(k|m)?\b/i,
    /\b(\d+(?:\.\d+)?)\s*(k|m)?\s*(?:php|pesos?)\b/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const multiplier = match[2]?.toLowerCase() === "m" ? 1_000_000
      : match[2]?.toLowerCase() === "k" ? 1_000
      : 1;
    const amount = Number(match[1]) * multiplier;
    if (Number.isFinite(amount) && amount > 0 && Number.isSafeInteger(Math.round(amount * 100))) {
      return amount;
    }
  }
  return null;
}


/**
 * Extract an explicitly requested new complete-build target from an AI
 * refinement instruction. Unlike extractPromptBudget, this recognizes
 * phrases such as "lower the total to 300k" and gives the latest target
 * amount precedence over the build's original budget.
 */
export function extractRefinementTargetBudget(prompt: string): number | null {
  const text = prompt.toLowerCase().replace(/,/g, "");
  const patterns = [
    /\b(?:new\s+target(?:\s+(?:budget|price|total))?|target(?:\s+(?:budget|price|total))?|aim\s+for|goal(?:\s+of)?|(?:lower|reduce|bring|drop).{0,48}?\bto)\s*(?:(?:is|of|at|around|about|approximately|approx\.?|a|an)\s*)?(₱|php|p)?\s*(\d+(?:\.\d+)?)\s*(k|m)?\b/i,
    /\b(?:to|under|below|within|up\s+to|no\s+more\s+than|not\s+more\s+than|at\s+most|maximum|max|cap(?:ped)?(?:\s+at)?|budget(?:\s+(?:of|is|around|about|approximately))?)\s*(₱|php|p)?\s*(\d+(?:\.\d+)?)\s*(k|m)?\b/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const currency = match[1];
    const rawAmount = Number(match[2]);
    const suffix = match[3]?.toLowerCase();
    const multiplier = suffix === "m" ? 1_000_000 : suffix === "k" ? 1_000 : 1;
    const amount = rawAmount * multiplier;

    // An unqualified small number is more likely to be a part dimension or
    // size than a PHP target. Currency symbols/codes or k/m suffixes remove
    // that ambiguity; full unqualified peso amounts must be four digits.
    if (!currency && !suffix && amount < 1_000) continue;
    if (Number.isFinite(amount) && amount > 0 && Number.isSafeInteger(Math.round(amount * 100))) {
      return amount;
    }
  }

  return null;
}


export type BikeRiderFit = {
  heightCm: number | null;
  inseamCm: number | null;
};

export function parseRiderHeightCm(prompt: string): number | null {
  const text = prompt.toLowerCase();
  const feet = text.match(/\b(\d)\s*(?:'|ft|feet)\s*(?:(\d{1,2})\s*(?:"|in|inches)?)?/);
  if (feet) {
    const inches = Number(feet[1]) * 12 + Number(feet[2] ?? 0);
    if (inches >= 48 && inches <= 84) return inches * 2.54;
  }
  const cm = text.match(/\b(\d{3})\s*cm\b/);
  if (cm && Number(cm[1]) >= 120 && Number(cm[1]) <= 220) return Number(cm[1]);
  const metres = text.match(/\b(1\.[2-9]\d?)\s*m\b/);
  if (metres) return Number(metres[1]) * 100;
  return null;
}

export function parseRiderInseamCm(prompt: string): number | null {
  const text = prompt.toLowerCase();
  const match = text.match(/\b(?:inseam|inside leg|leg length)\s*(?:is|of|:)?\s*(\d{2,3}(?:\.\d+)?)\s*(cm|centimetres?|centimeters?|inches?|inch|in)\b/);
  if (!match) return null;
  const value = Number(match[1]);
  const cm = /^in/.test(match[2]) ? value * 2.54 : value;
  return Number.isFinite(cm) && cm >= 40 && cm <= 120 ? cm : null;
}

export function resolveBikeRiderFit(
  prompt: string,
  supplied?: Partial<BikeRiderFit> | null,
): BikeRiderFit {
  return {
    heightCm: supplied?.heightCm ?? parseRiderHeightCm(prompt),
    inseamCm: supplied?.inseamCm ?? parseRiderInseamCm(prompt),
  };
}

export function inferBikeIntent(prompt: string, modelIntent?: unknown): BikeBuildIntent {
  const text = prompt.toLowerCase();
  const model = modelIntent && typeof modelIntent === "object" && !Array.isArray(modelIntent)
    ? modelIntent as Record<string, unknown>
    : {};
  const modelStyle = isOneOf(model.ridingStyle, BIKE_RIDING_STYLES) ? model.ridingStyle : "unspecified";
  const modelPriorities = Array.isArray(model.priorities)
    ? model.priorities.filter((value): value is BikeBuildPriority => isOneOf(value, BIKE_BUILD_PRIORITIES))
    : [];
  const modelMode = isOneOf(model.selectionMode, BIKE_SELECTION_MODES) ? model.selectionMode : "balanced";
  const modelPricePreference = isOneOf(model.pricePreference, BIKE_PRICE_PREFERENCES)
    ? model.pricePreference
    : "none";
  const surprise = hasAny(text, [/\bsurprise me\b/, /\byou decide\b/, /\byou choose\b/, /\bpick for me\b/, /\bchoose for me\b/]);
  const explicitPricePreference = explicitPrice(text);
  const budgetCeilingOnly = extractPromptBudget(prompt) !== null && explicitPricePreference === null;
  const pricePreference = explicitPricePreference ??
    (surprise || budgetCeilingOnly ? "none" : modelPricePreference);
  const detectedPriorities = explicitPriorities(text);
  const style = explicitStyle(text) ?? (surprise ? "all_round" : modelStyle);
  // A vague "surprise me" cannot be reinterpreted by the model as "buy the cheapest".
  const priorities = [...new Set([
    ...detectedPriorities,
    ...modelPriorities.filter((priority) =>
      !((surprise || budgetCeilingOnly) && pricePreference === "none" && priority === "value")
    ),
  ])].slice(0, 5);
  let selectionMode: BikeSelectionMode;
  if (pricePreference === "lowest_cost") selectionMode = "economy";
  else if (pricePreference === "best_value") selectionMode = "value";
  else if (pricePreference === "premium") selectionMode = "premium";
  else if ((surprise || budgetCeilingOnly) && detectedPriorities.length === 0 &&
    priorities.length === 0) selectionMode = "balanced";
  else if (detectedPriorities.includes("performance")) selectionMode = "performance";
  else if (detectedPriorities.includes("comfort")) selectionMode = "comfort";
  else if (detectedPriorities.includes("durability")) selectionMode = "durability";
  else if (detectedPriorities.includes("lightweight")) selectionMode = "lightweight";
  else if (detectedPriorities.includes("versatility")) selectionMode = "versatile";
  else if (detectedPriorities.includes("style")) selectionMode = "style";
  else selectionMode = surprise ? "balanced" : modelMode;

  return { ridingStyle: style, priorities, selectionMode, pricePreference };
}

const STYLE_TERMS: Record<BikeRidingStyle, string[]> = {
  road: ["road", "drop bar", "700c", "endurance", "aero"],
  mountain: ["mountain", "mtb", "trail", "enduro", "cross country", "downhill", "29er", "29 inch"],
  gravel: ["gravel", "bikepacking", "adventure", "mixed surface", "650b"],
  commuting: ["commuter", "commuting", "urban", "city", "hybrid", "puncture resistant", "reflective"],
  touring: ["touring", "bikepacking", "endurance", "long distance", "durable", "comfort"],
  racing: ["race", "racing", "aero", "competition", "performance", "stiff"],
  downhill: ["downhill", "enduro", "gravity", "suspension", "traction", "reinforced"],
  trail: ["trail", "mountain", "mtb", "all mountain", "traction"],
  fitness: ["fitness", "training", "road", "hybrid", "efficient"],
  casual: ["comfort", "leisure", "hybrid", "recreation", "easy ride"],
  all_round: ["versatile", "all round", "hybrid", "reliable", "multipurpose", "balanced"],
  unspecified: [],
};
const PRIORITY_TERMS: Record<BikeBuildPriority, string[]> = {
  comfort: ["comfort", "comfortable", "ergonomic", "endurance", "padded", "gel", "suspension", "wide"],
  performance: ["performance", "race", "racing", "aero", "stiff", "hydraulic", "precision", "speed"],
  durability: ["durable", "durability", "reinforced", "stainless", "sealed bearing", "robust", "long lasting"],
  lightweight: ["lightweight", "light weight", "carbon", "titanium", "low weight", "grams"],
  versatility: ["versatile", "all round", "hybrid", "adaptable", "multipurpose", "gravel"],
  style: ["colour", "color", "finish", "matte", "gloss", "design", "aesthetic"],
  wet_weather: ["wet weather", "rain", "grip", "traction", "sealed", "puncture resistant", "disc brake"],
  low_maintenance: ["low maintenance", "sealed", "reliable", "durable", "easy service"],
  value: ["value", "affordable", "sale", "discount", "cost effective"],
};

export function bikeIntentSearchTerms(intent: BikeBuildIntent): string[] {
  const priceTerms = intent.pricePreference === "best_value"
    ? ["good value", "sale", "discount", "reliable", "durable", "efficient"]
    : intent.pricePreference === "premium"
      ? ["premium", "high end", "professional", "carbon", "titanium", "hydraulic"]
      : [];
  return [...new Set([
    ...STYLE_TERMS[intent.ridingStyle],
    ...intent.priorities.flatMap((priority) => PRIORITY_TERMS[priority]),
    ...priceTerms,
  ].map((term) => term.toLowerCase()))];
}

export function describeBikeIntent(intent: BikeBuildIntent, budgetFallback = false): string {
  const styles: Record<BikeRidingStyle, string> = {
    road: "road riding", mountain: "mountain biking", gravel: "gravel riding",
    commuting: "daily commuting", touring: "touring and long-distance riding",
    racing: "racing", downhill: "downhill riding", trail: "trail riding",
    fitness: "fitness riding", casual: "casual riding",
    all_round: "a versatile all-round bike", unspecified: "your general riding needs",
  };
  const labels: Record<BikeBuildPriority, string> = {
    comfort: "comfort", performance: "performance", durability: "durability",
    lightweight: "low weight", versatility: "versatility", style: "appearance",
    wet_weather: "wet-weather use", low_maintenance: "low maintenance", value: "value",
  };
  const priorities = intent.priorities.length
    ? intent.priorities.map((value) => labels[value]).join(", ")
    : "a balanced mix of fit, suitability, and practicality";
  let priceNote = "Your budget was treated as a spending limit, not a request to choose the cheapest parts.";
  if (intent.pricePreference === "lowest_cost") priceNote = "The selection prioritizes the lowest-priced complete build that meets the compatibility and request constraints.";
  if (intent.pricePreference === "best_value") priceNote = "The selection favors value rather than simply choosing the cheapest parts.";
  if (intent.pricePreference === "premium") priceNote = "Premium-oriented options were considered without assuming the most expensive part is automatically best.";
  if (budgetFallback) priceNote = "No complete build could fit within your budget, so I selected the lowest-priced complete build that best preserves your riding request and compatibility.";
  return "I interpreted your request as a build for " + styles[intent.ridingStyle] +
    ", prioritizing " + priorities + ". " +
    (intent.selectionMode === "balanced" ? "I used a balanced selection approach instead of defaulting to the lowest-priced option. " : "") +
    priceNote;
}
