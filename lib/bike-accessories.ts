import type { BikeBuildIntent, BikeRidingStyle } from "@/lib/bike-intent";
import type { BikeAccessoryProduct } from "@/lib/data/customer/bike-builder";

export type BikeAccessoryKind =
  | "helmet"
  | "lights"
  | "lock"
  | "pump"
  | "repair"
  | "hydration"
  | "rain-gear"
  | "bags"
  | "apparel";

export type BikeAccessoryRecommendation = {
  category: BikeAccessoryKind;
  reason: string;
  product: Pick<
    BikeAccessoryProduct,
    "id" | "name" | "slug" | "description" | "price" | "stock" | "image"
  >;
};

const KIND_PATTERNS: Array<{ kind: BikeAccessoryKind; pattern: RegExp }> = [
  { kind: "helmet", pattern: /(helmet|full[- ]?face)/i },
  { kind: "lights", pattern: /\b(light|lights|lamp|lighting|led)\b/i },
  { kind: "lock", pattern: /\b(lock|security)\b/i },
  { kind: "pump", pattern: /\b(pump|inflator)\b/i },
  { kind: "repair", pattern: /\b(repair kit|patch kit|multi[- ]?tool|tire lever|tyre lever|spare tube)\b/i },
  { kind: "hydration", pattern: /\b(bottle|hydration|water cage|bottle cage)\b/i },
  { kind: "rain-gear", pattern: /\b(rain|waterproof|shoe cover|fender|mudguard)\b/i },
  { kind: "bags", pattern: /\b(bag|pannier|rack|saddle bag|frame bag)\b/i },
  { kind: "apparel", pattern: /\b(short|bib|glove|glasses|shoe|jersey|goggle)\b/i },
];

const STYLE_SCORES: Record<BikeRidingStyle, Record<BikeAccessoryKind, number>> = {
  road: { helmet: 10, lights: 6, lock: 2, pump: 8, repair: 6, hydration: 9, "rain-gear": 2, bags: 3, apparel: 7 },
  mountain: { helmet: 10, lights: 5, lock: 1, pump: 8, repair: 9, hydration: 7, "rain-gear": 4, bags: 4, apparel: 7 },
  gravel: { helmet: 9, lights: 6, lock: 2, pump: 8, repair: 9, hydration: 9, "rain-gear": 5, bags: 9, apparel: 6 },
  commuting: { helmet: 9, lights: 10, lock: 10, pump: 5, repair: 6, hydration: 5, "rain-gear": 8, bags: 7, apparel: 3 },
  touring: { helmet: 8, lights: 8, lock: 6, pump: 9, repair: 9, hydration: 9, "rain-gear": 8, bags: 10, apparel: 5 },
  racing: { helmet: 10, lights: 5, lock: 1, pump: 8, repair: 5, hydration: 8, "rain-gear": 3, bags: 2, apparel: 9 },
  downhill: { helmet: 10, lights: 5, lock: 1, pump: 8, repair: 8, hydration: 7, "rain-gear": 5, bags: 2, apparel: 8 },
  trail: { helmet: 10, lights: 5, lock: 1, pump: 8, repair: 8, hydration: 7, "rain-gear": 4, bags: 3, apparel: 7 },
  fitness: { helmet: 9, lights: 6, lock: 3, pump: 7, repair: 5, hydration: 9, "rain-gear": 3, bags: 3, apparel: 6 },
  casual: { helmet: 9, lights: 7, lock: 7, pump: 5, repair: 4, hydration: 6, "rain-gear": 4, bags: 4, apparel: 3 },
  all_round: { helmet: 9, lights: 7, lock: 7, pump: 6, repair: 5, hydration: 7, "rain-gear": 4, bags: 4, apparel: 4 },
  unspecified: { helmet: 8, lights: 6, lock: 5, pump: 5, repair: 5, hydration: 6, "rain-gear": 3, bags: 3, apparel: 3 },
};

const STYLE_LABELS: Record<BikeRidingStyle, string> = {
  road: "road riding",
  mountain: "mountain biking",
  gravel: "gravel riding",
  commuting: "daily commuting",
  touring: "touring",
  racing: "racing",
  downhill: "downhill riding",
  trail: "trail riding",
  fitness: "fitness riding",
  casual: "casual riding",
  all_round: "all-round riding",
  unspecified: "general riding",
};

const ALIASES: Record<BikeAccessoryKind, string[]> = {
  helmet: ["helmet", "helmets"],
  lights: ["light", "lights", "bike light", "bike lights"],
  lock: ["lock", "locks", "bike lock"],
  pump: ["pump", "bike pump", "inflator"],
  repair: ["repair kit", "patch kit", "multitool", "multi tool"],
  hydration: ["bottle", "water bottle", "bottle cage", "hydration"],
  "rain-gear": ["rain gear", "waterproof", "shoe cover", "fender"],
  bags: ["bag", "bike bag", "pannier", "rack"],
  apparel: ["gloves", "glove", "shorts", "bib shorts", "jersey", "glasses"],
};

const EXCLUSION_PREFIXES = [
  "already have",
  "already own",
  "i have",
  "i already use",
  "don't need",
  "do not need",
  "no need for",
  "not looking for",
];

function productText(product: BikeAccessoryProduct): string {
  return [product.name, product.description ?? "", ...(product.specs ?? [])]
    .join(" ")
    .toLowerCase();
}

function productKind(product: BikeAccessoryProduct): BikeAccessoryKind | null {
  const text = productText(product);
  return KIND_PATTERNS.find((entry) => entry.pattern.test(text))?.kind ?? null;
}

function requestedKinds(prompt: string): Set<BikeAccessoryKind> {
  const text = prompt.toLowerCase();
  return new Set((Object.keys(ALIASES) as BikeAccessoryKind[]).filter((kind) =>
    ALIASES[kind].some((alias) => text.includes(alias)),
  ));
}

function excludedKinds(prompt: string): Set<BikeAccessoryKind> {
  const text = prompt.toLowerCase();
  return new Set((Object.keys(ALIASES) as BikeAccessoryKind[]).filter((kind) =>
    ALIASES[kind].some((alias) =>
      EXCLUSION_PREFIXES.some((prefix) =>
        text.includes(prefix + " " + alias) ||
        text.includes(prefix + " a " + alias) ||
        text.includes(prefix + " my " + alias),
      ),
    ),
  ));
}

function reasonFor(kind: BikeAccessoryKind, intent: BikeBuildIntent): string {
  const style = STYLE_LABELS[intent.ridingStyle];
  const reasons: Record<BikeAccessoryKind, string> = {
    helmet: "Adds an important layer of rider protection for " + style + ".",
    lights: "Helps you stay visible to other road users in low-light conditions.",
    lock: "Helps secure the bike when you stop or park during a ride.",
    pump: "Helps maintain tyre pressure for a more reliable ride.",
    repair: "Useful for handling punctures and minor roadside or trail repairs.",
    hydration: "Supports hydration during " + style + ".",
    "rain-gear": "Helps keep you more comfortable when riding in wet weather.",
    bags: "Adds practical carrying capacity for " + style + ".",
    apparel: "Adds comfort or protection for " + style + ".",
  };
  return reasons[kind];
}

/**
 * Match AI-interpreted riding intent to real, currently stocked products in the
 * existing Accessories category. Recommendations are optional and stay outside
 * the bicycle build subtotal and part-compatibility set.
 */
export function recommendBikeAccessories(
  products: BikeAccessoryProduct[],
  intent: BikeBuildIntent,
  prompt: string,
  limit = 4,
): BikeAccessoryRecommendation[] {
  const requested = requestedKinds(prompt);
  const excluded = excludedKinds(prompt);

  const ranked = products
    .filter((product) => product.stock > 0 && Number.isFinite(product.price) && product.price >= 0)
    .map((product) => {
      const kind = productKind(product);
      if (!kind || excluded.has(kind)) return null;

      let score = STYLE_SCORES[intent.ridingStyle][kind];
      if (requested.has(kind)) score += 20;
      if (intent.priorities.includes("wet_weather") && kind === "rain-gear") score += 5;
      if (intent.priorities.includes("comfort") && (kind === "hydration" || kind === "apparel")) score += 2;
      if (intent.priorities.includes("durability") && (kind === "repair" || kind === "lock")) score += 2;
      if (intent.priorities.includes("performance") && (kind === "helmet" || kind === "hydration" || kind === "apparel")) score += 1;

      const text = productText(product);
      if (kind === "helmet") {
        if (["mountain", "trail", "downhill"].includes(intent.ridingStyle) && /full[- ]?face|downhill|bmx/i.test(text)) score += 5;
        if (["commuting", "casual", "fitness"].includes(intent.ridingStyle) && /everyday|commut|urban|road/i.test(text)) score += 4;
        if (["commuting", "casual", "fitness", "road"].includes(intent.ridingStyle) && /full[- ]?face|downhill|bmx/i.test(text)) score -= 5;
      }
      return { product, kind, score };
    })
    .filter((item): item is { product: BikeAccessoryProduct; kind: BikeAccessoryKind; score: number } => item !== null && item.score >= 4)
    .sort((a, b) => b.score - a.score || a.product.price - b.product.price || a.product.id.localeCompare(b.product.id));

  const selectedKinds = new Set<BikeAccessoryKind>();
  const recommendations: BikeAccessoryRecommendation[] = [];
  for (const item of ranked) {
    if (selectedKinds.has(item.kind)) continue;
    selectedKinds.add(item.kind);
    const reason = requested.has(item.kind)
      ? "You asked for this type of accessory. " + reasonFor(item.kind, intent)
      : reasonFor(item.kind, intent);

    recommendations.push({
      category: item.kind,
      reason,
      product: {
        id: item.product.id,
        name: item.product.name,
        slug: item.product.slug,
        description: item.product.description,
        price: item.product.price,
        stock: item.product.stock,
        image: item.product.image,
      },
    });
    if (recommendations.length >= Math.max(1, Math.min(6, limit))) break;
  }
  return recommendations;
}
