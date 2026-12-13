import { builderAxes } from "@/lib/builder-options";
import { legacyOptions, optionKey } from "@/lib/product-options";
import type { BuilderProduct, BuilderStep } from "@/lib/data/customer/bike-builder";
import { bikeIntentSearchTerms, inferBikeIntent, resolveBikeRiderFit, type BikeBuildIntent, type BikeRiderFit } from "@/lib/bike-intent";

export type PreferredBikeSelection = {
  productId: string;
  variantOptions: Record<string, string>;
  reason: string;
};
export type ResolvedBikeSelection = {
  stepNumber: number;
  productId: string;
  product: BuilderProduct;
  axisValues: Record<string, string>;
  reason: string;
};
export type BikeCompatibilityCheck = {
  area: string;
  status: "match" | "mismatch" | "unknown";
  detail: string;
};
export type BikeBuildCompatibility = {
  status: "compatible" | "best_match" | "unverified";
  matches: number;
  conflicts: number;
  unknowns: number;
  checks: BikeCompatibilityCheck[];
  notice: string;
};

type Candidate = {
  stepNumber: number;
  product: BuilderProduct;
  axisValues: Record<string, string>;
  preference: number;
  preferredProduct: boolean;
  preferredVariant: boolean;
  reason: string;
};
type PartialBuild = {
  items: Candidate[];
  conflicts: number;
  unknowns: number;
  matches: number;
  preference: number;
  totalCents: number;
};

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "want", "need",
  "bike", "bicycle", "build", "make", "please", "have", "has", "use",
  "using", "riding", "ride", "your", "about", "around", "under", "over",
  "height", "tall", "cm", "inch", "inches", "cheapest", "affordable", "lowest", "priced", "price", "minimum", "least", "expensive", "priciest", "highest", "maximum", "option", "possible", "complete", "setup",
]);

function promptTerms(prompt: string): string[] {
  return [...new Set(
    prompt.toLowerCase().match(/[a-z0-9.]+/g)?.filter(
      (term) => term.length > 2 && !STOP_WORDS.has(term),
    ) ?? [],
  )];
}
function textMatchScore(value: string, terms: string[]): number {
  const searchable = value.toLowerCase();
  return terms.reduce((score, term) => score + (searchable.includes(term) ? 1 : 0), 0);
}
function productText(product: BuilderProduct): string {
  return [product.name, product.description ?? "", ...(product.specs ?? [])].join("\n");
}
function frameSizeRank(value: string | undefined): number | null {
  if (!value) return null;
  const normalized = value.toLowerCase().replace(/[-_]/g, " ").trim();
  if (/^(xxs|2xs|2x small|extra extra small)$/.test(normalized)) return -1;
  if (/^(xs|x small|extra small)$/.test(normalized)) return 0;
  if (/^(s|small)$/.test(normalized)) return 1;
  if (/^(m|medium)$/.test(normalized)) return 2;
  if (/^(l|large)$/.test(normalized)) return 3;
  if (/^(xl|x large|extra large)$/.test(normalized)) return 4;
  if (/^(xxl|2xl|2x large|extra extra large)$/.test(normalized)) return 5;
  return null;
}
function targetFrameRank(heightCm: number, inseamCm: number | null = null): number {
  let rank = heightCm < 150 ? 0
    : heightCm < 160 ? 1
    : heightCm < 170 ? 2
    : heightCm < 180 ? 3
    : heightCm < 190 ? 4
    : 5;

  // Height remains the primary sizing signal. Inseam adjusts by at most one
  // size only for clearly shorter/longer leg proportions. The catalogue does
  // not contain manufacturer geometry charts, so final fit still needs review.
  if (inseamCm !== null && heightCm > 0) {
    const proportion = inseamCm / heightCm;
    if (proportion < 0.435) rank -= 1;
    else if (proportion > 0.49) rank += 1;
  }
  return Math.max(0, Math.min(5, rank));
}
function chooseAxisValues(
  step: BuilderStep,
  product: BuilderProduct,
  prompt: string,
  terms: string[],
  fit: BikeRiderFit,
): Record<string, string> {
  const result: Record<string, string> = {};
  const height = fit.heightCm;
  for (const axis of builderAxes(step, product)) {
    if (!axis.options.length) continue;
    let chosen = axis.options[0];
    if (step.stepNumber === 1 && /size|frame/i.test(axis.label) && height !== null) {
      const target = targetFrameRank(height, fit.inseamCm);
      const ranked = axis.options
        .map((value) => ({ value, rank: frameSizeRank(value) }))
        .filter((entry): entry is { value: string; rank: number } => entry.rank !== null)
        .sort((a, b) => Math.abs(a.rank - target) - Math.abs(b.rank - target));
      if (ranked[0]) chosen = ranked[0].value;
    } else {
      const matching = axis.options
        .map((value) => ({ value, score: textMatchScore(value, terms) }))
        .sort((a, b) => b.score - a.score);
      if (matching[0]?.score) chosen = matching[0].value;
    }
    result[axis.label] = chosen;
  }
  return result;
}
function selectionTierScore(product: BuilderProduct, products: BuilderProduct[], intent: BikeBuildIntent): number {
  if (products.length < 3) return 0;
  const prices = products.map((item) => item.price).sort((a, b) => a - b);
  const min = prices[0];
  const max = prices[prices.length - 1];
  if (max <= min) return 0;
  const percentile = (product.price - min) / (max - min);

  if (intent.selectionMode === "balanced" && intent.pricePreference === "none") {
    // A mild middle-tier tie-breaker avoids treating "surprise me" as "cheapest".
    // Price is not treated as proof of quality.
    return Math.max(0, 8 - Math.abs(percentile - 0.5) * 12);
  }

  if (intent.selectionMode === "value" || intent.pricePreference === "best_value") {
    // Best value is not the same as lowest price: favour a capable middle tier
    // and give a modest bonus to a genuine catalogue sale.
    const tier = Math.max(0, 10 - Math.abs(percentile - 0.35) * 20);
    const discount = product.compareAtPrice && product.compareAtPrice > product.price
      ? Math.min(3, ((product.compareAtPrice - product.price) / product.compareAtPrice) * 6)
      : 0;
    return tier + discount;
  }

  if (intent.selectionMode === "premium" || intent.pricePreference === "premium") {
    return percentile * 5;
  }
  return 0;
}

function makeCandidates(
  step: BuilderStep,
  preferred: PreferredBikeSelection | undefined,
  prompt: string,
  pricePriority: "cheapest" | "most_expensive" | null,
  intent: BikeBuildIntent,
  fit: BikeRiderFit,
  preservePreferred = false,
  favorPreferred = false,
): Candidate[] {
  const terms = promptTerms(prompt);
  const intentTerms = bikeIntentSearchTerms(intent);
  const height = fit.heightCm;
  const products = step.products.filter(
    (product) => product.stock > 0 && Number.isFinite(product.price) && product.price >= 0,
  );
  const scoreProduct = (product: BuilderProduct) =>
    textMatchScore(productText(product), terms) * 4 +
    textMatchScore(productText(product), intentTerms) * 8 +
    (product.id === preferred?.productId ? (favorPreferred ? 1_000 : 3) : 0) +
    selectionTierScore(product, products, intent);
  const rankedProducts = [...products].sort((a, b) => {
    if (pricePriority === "cheapest") {
      return a.price - b.price || scoreProduct(b) - scoreProduct(a) || a.id.localeCompare(b.id);
    }
    if (pricePriority === "most_expensive") {
      return b.price - a.price || scoreProduct(b) - scoreProduct(a) || a.id.localeCompare(b.id);
    }
    return scoreProduct(b) - scoreProduct(a) || a.id.localeCompare(b.id);
  });
  const preferredProduct = products.find((product) => product.id === preferred?.productId);
  const selectedProducts = preservePreferred
    ? (preferredProduct ? [preferredProduct] : [])
    : rankedProducts.slice(0, 18);
  const priceExtremeProduct = pricePriority
    ? [...products].sort((a, b) => pricePriority === "most_expensive"
        ? b.price - a.price || a.id.localeCompare(b.id)
        : a.price - b.price || a.id.localeCompare(b.id))[0]
    : undefined;
  for (const requiredProduct of [preferredProduct, priceExtremeProduct]) {
    if (requiredProduct && !selectedProducts.some((product) => product.id === requiredProduct.id)) {
      selectedProducts.push(requiredProduct);
    }
  }

  const candidates: Candidate[] = [];
  for (const product of selectedProducts) {
    const isPreferredProduct = product.id === preferred?.productId;
    const basePreference =
      textMatchScore(productText(product), terms) * 4 +
      textMatchScore(productText(product), intentTerms) * 8 +
      (isPreferredProduct ? (favorPreferred ? 1_000 : 3) : 0) +
      selectionTierScore(product, products, intent);
    const availableVariants = (product.variants ?? []).filter(
      (variant) => variant.available && variant.stock > 0,
    );

    if (availableVariants.length) {
      const preferredOptions = isPreferredProduct ? preferred?.variantOptions ?? {} : {};
      const preferredVariant = availableVariants.find(
        (variant) => optionKey(legacyOptions(variant)) === optionKey(preferredOptions),
      );
      const rankedVariants = [...availableVariants].sort((a, b) => {
        if (pricePriority === "cheapest") return a.price - b.price || a.id.localeCompare(b.id);
        if (pricePriority === "most_expensive") return b.price - a.price || a.id.localeCompare(b.id);
        const aOptions = legacyOptions(a);
        const bOptions = legacyOptions(b);
        const aPreferred = optionKey(aOptions) === optionKey(preferredOptions) && isPreferredProduct ? 1 : 0;
        const bPreferred = optionKey(bOptions) === optionKey(preferredOptions) && isPreferredProduct ? 1 : 0;
        let aFit = textMatchScore(Object.values(aOptions).join(" "), terms) * 3 +
          textMatchScore(Object.values(aOptions).join(" "), intentTerms) * 6 + aPreferred * (favorPreferred ? 1_000 : 3);
        let bFit = textMatchScore(Object.values(bOptions).join(" "), terms) * 3 +
          textMatchScore(Object.values(bOptions).join(" "), intentTerms) * 6 + bPreferred * (favorPreferred ? 1_000 : 3);
        if (step.stepNumber === 1 && height !== null) {
          const sizeKey = Object.keys(aOptions).find((key) => /size|frame/i.test(key));
          if (sizeKey) {
            const target = targetFrameRank(height, fit.inseamCm);
            const aRank = frameSizeRank(aOptions[sizeKey]);
            const bRank = frameSizeRank(bOptions[sizeKey]);
            if (aRank !== null) aFit += Math.max(0, 10 - Math.abs(aRank - target) * 4);
            if (bRank !== null) bFit += Math.max(0, 10 - Math.abs(bRank - target) * 4);
          }
        }
        return bFit - aFit || a.id.localeCompare(b.id);
      });
      // Keep representative variants for each technical standard, not only
      // the cheapest few. Compatibility may depend on a less common clamp,
      // seatpost, axle, freehub, tire, or thread size.
      const compatibilityLabels = /diameter|clamp|steerer|freehub|driver|axle|wheel|rim|tire|tyre|bottom|bb|brake|mount|thread/i;
      const pickedVariants: typeof rankedVariants = [];
      const signatures = new Set<string>();
      for (const variant of rankedVariants) {
        const options = legacyOptions(variant);
        const technical = Object.entries(options)
          .filter(([label]) => compatibilityLabels.test(label) || (step.stepNumber === 5 && /diameter/i.test(label)))
          .sort(([a], [b]) => a.localeCompare(b));
        const signature = technical.length
          ? JSON.stringify(technical)
          : "general:" + JSON.stringify(Object.entries(options).sort(([a], [b]) => a.localeCompare(b)));
        if (signatures.has(signature)) continue;
        signatures.add(signature);
        pickedVariants.push(variant);
        if (pickedVariants.length >= 8) break;
      }
      let variants = preservePreferred
        ? (preferredVariant ? [preferredVariant] : [])
        : pickedVariants.slice(0, 8);
      // In ordinary recommendation mode, preserve the AI-selected variant.
      // Only add the price extreme when the customer explicitly requested price optimization.
      const priceExtremeVariant = pricePriority
        ? [...availableVariants].sort((a, b) => pricePriority === "most_expensive"
            ? b.price - a.price || a.id.localeCompare(b.id)
            : a.price - b.price || a.id.localeCompare(b.id))[0]
        : undefined;
      if (!preservePreferred) {
        const requiredVariants = pricePriority
          ? [priceExtremeVariant, preferredVariant]
          : [preferredVariant];
        for (const requiredVariant of requiredVariants) {
          if (requiredVariant && !variants.some((variant) => variant.id === requiredVariant.id)) {
            if (variants.length < 8) variants.push(requiredVariant);
            else variants[variants.length - 1] = requiredVariant;
          }
        }
      }
      for (const variant of variants) {
        const axisValues = legacyOptions(variant);
        const isPreferredVariant =
          isPreferredProduct && optionKey(axisValues) === optionKey(preferredOptions);
        const selectedProduct: BuilderProduct = {
          ...product,
          price: variant.price,
          stock: Math.min(product.catalogueStock ?? product.stock, variant.stock),
        };
        if (selectedProduct.stock <= 0) continue;
        candidates.push({
          stepNumber: step.stepNumber,
          product: selectedProduct,
          axisValues,
          preference: basePreference + (isPreferredVariant ? (favorPreferred ? 1_000 : 3) : 0),
          preferredProduct: isPreferredProduct,
          preferredVariant: isPreferredVariant,
          reason: isPreferredProduct
            ? (preferred?.reason ?? "Selected from your riding requirements.")
            : "Alternative part selected to improve the compatibility of your complete build.",
        });
      }
    } else {
      const axisValues = (preservePreferred || (favorPreferred && isPreferredProduct))
        ? (preferred?.variantOptions ?? chooseAxisValues(step, product, prompt, terms, fit))
        : chooseAxisValues(step, product, prompt, terms, fit);
      candidates.push({
        stepNumber: step.stepNumber,
        product,
        axisValues,
        preference: basePreference,
        preferredProduct: isPreferredProduct,
        preferredVariant: false,
        reason: isPreferredProduct
          ? (preferred?.reason ?? "Selected from your riding requirements.")
          : "Alternative part selected to improve the compatibility of your complete build.",
      });
    }
  }
  return candidates.sort((a, b) => {
    if (pricePriority === "cheapest") return a.product.price - b.product.price || b.preference - a.preference;
    if (pricePriority === "most_expensive") return b.product.price - a.product.price || b.preference - a.preference;
    return b.preference - a.preference || a.product.id.localeCompare(b.product.id);
  }).slice(0, 48);
}
function selectedText(candidate: Candidate): string {
  const optionText = Object.entries(candidate.axisValues)
    .map(([label, value]) => label + ": " + value);
  return [productText(candidate.product), ...optionText].join("\n");
}
function optionValue(candidate: Candidate, pattern: RegExp): string | null {
  const entry = Object.entries(candidate.axisValues).find(([label]) => pattern.test(label));
  return entry?.[1] ?? null;
}
function labeledValue(text: string, labels: string): string | null {
  const expression = new RegExp(
    "(?:^|[\\n;,|])\\s*(?:" + labels + ")\\s*[:=\\-]?\\s*([^\\n;,|]+)",
    "i",
  );
  return text.match(expression)?.[1]?.trim() ?? null;
}
function parseDiameterMm(value: string | null): number | null {
  if (!value) return null;
  const text = value.toLowerCase().trim();
  const fraction = text.match(/\b(\d+)\s*[- ]\s*(\d+)\s*\/\s*(\d+)\s*(?:"|in|inch)?/);
  if (fraction) {
    const denominator = Number(fraction[3]);
    if (!denominator) return null;
    return (Number(fraction[1]) + Number(fraction[2]) / denominator) * 25.4;
  }
  const number = text.match(/\d+(?:\.\d+)?/);
  if (!number) return null;
  const parsed = Number(number[0]);
  if (/mm\b/.test(text)) return parsed;
  if (/\b(?:in|inch|inches)\b|"/.test(text) || parsed < 5) return parsed * 25.4;
  return parsed;
}
function seatpostDiameter(candidate: Candidate): number | null {
  const option = optionValue(candidate, /seat.?post|post diameter|^diameter$/i);
  const labeled = labeledValue(selectedText(candidate), "seat\\s*post(?:\\s*(?:diameter|size))?|post\\s*diameter");
  return parseDiameterMm(option ?? labeled);
}
function barClampDiameter(candidate: Candidate): number | null {
  const option = optionValue(candidate, /handlebar.*clamp|bar.*clamp|(?<!steerer\s)clamp diameter|^diameter$/i);
  const labeled = labeledValue(selectedText(candidate), "(?:handlebar|bar)\\s*clamp(?:\\s*(?:diameter|size))?|(?<!steerer\\s)clamp\\s*diameter");
  return parseDiameterMm(option ?? labeled);
}
function steererDiameter(candidate: Candidate): number | null {
  const option = optionValue(candidate, /steerer/i);
  const labeled = labeledValue(selectedText(candidate), "steerer(?:\\s*tube)?(?:\\s*(?:clamp|diameter|size))?");
  return parseDiameterMm(option ?? labeled);
}
function wheelSizes(candidate: Candidate): Set<string> {
  const source = [
    optionValue(candidate, /wheel size|rim size|tire size|tyre size/i) ?? "",
    labeledValue(selectedText(candidate), "wheel\\s*size|rim\\s*size|tire\\s*size|tyre\\s*size|bead\\s*seat\\s*diameter") ?? "",
    productText(candidate.product),
  ].join(" ");
  const result = new Set<string>();
  if (/\b(?:29(?:er)?|622|700c)\b|29\s*[x×]|700\s*[x×]/i.test(source)) result.add("622");
  if (/\b(?:27\.5|650b|584)\b|27\.5\s*[x×]|650b\s*[x×]/i.test(source)) result.add("584");
  if (/\b(?:26(?:er)?|559)\b|26\s*[x×]/i.test(source)) result.add("559");
  if (/\b(?:24(?:er)?|507)\b|24\s*[x×]/i.test(source)) result.add("507");
  return result;
}
function tireDimensions(candidate: Candidate): { sizes: Set<string>; widthMm: number | null } {
  const source = [
    optionValue(candidate, /tire size|tyre size/i) ?? "",
    labeledValue(selectedText(candidate), "tire\\s*size|tyre\\s*size") ?? "",
    productText(candidate.product),
  ].join(" ");
  const match = source.match(/\b(29|27\.5|26|700|650b|622|584|559)\s*(?:["']\s*)?[x×]\s*(\d+(?:\.\d+)?)\s*(c|mm|["']|in)?/i);
  const sizes = wheelSizes(candidate);
  if (!match) return { sizes, widthMm: null };
  const diameter = match[1].toLowerCase();
  const width = Number(match[2]);
  const isRoadSizing = /^(700|650b|622|584|559)$/.test(diameter);
  return { sizes, widthMm: isRoadSizing ? width : width * 25.4 };
}
function maximumTireClearanceMm(candidate: Candidate): number | null {
  const value =
    optionValue(candidate, /max(?:imum)? tire|tire clearance|tyre clearance/i) ??
    labeledValue(selectedText(candidate), "max(?:imum)?\\s*(?:tire|tyre)\\s*(?:width|clearance)|(?:tire|tyre)\\s*clearance");
  return parseDiameterMm(value);
}
function axleStandards(candidate: Candidate): Set<string> {
  const source = selectedText(candidate).toLowerCase();
  const result = new Set<string>();
  const patterns = [
    /(?:12\s*x\s*148|148\s*x\s*12)/g,
    /(?:12\s*x\s*142|142\s*x\s*12)/g,
    /(?:15\s*x\s*110|110\s*x\s*15)/g,
    /(?:15\s*x\s*100|100\s*x\s*15)/g,
    /(?:12\s*x\s*100|100\s*x\s*12)/g,
    /(?:9\s*x\s*100|100\s*x\s*9)/g,
  ];
  const names = ["12x148", "12x142", "15x110", "15x100", "12x100", "9x100"];
  patterns.forEach((pattern, index) => {
    if (pattern.test(source)) result.add(names[index]);
  });
  if (/\bboost\s*148\b/.test(source)) result.add("12x148");
  return result;
}
function compareRequiredStandards(
  area: string,
  frame: Set<string>,
  wheelset: Set<string>,
): BikeCompatibilityCheck {
  if (!frame.size || !wheelset.size) {
    return {
      area,
      status: "unknown",
      detail: "Frame dropout and wheel hub axle standards are not both listed.",
    };
  }
  const compatible = [...wheelset].every((standard) => frame.has(standard));
  return {
    area,
    status: compatible ? "match" : "mismatch",
    detail: compatible
      ? "The wheelset axle standards are supported by the frameset."
      : "The frameset and wheelset list different axle standards (" + [...frame].join("/") + " vs " + [...wheelset].join("/") + ").",
  };
}
function freehubStandards(candidate: Candidate): Set<string> {
  const source = [
    optionValue(candidate, /freehub|driver/i) ?? "",
    labeledValue(selectedText(candidate), "free\\s*hub(?:\\s*body)?(?:\\s*standard)?|cassette\\s*interface|driver\\s*standard") ?? "",
    productText(candidate.product),
  ].join(" ").toLowerCase();
  const result = new Set<string>();
  if (/micro\s*spline|microspline/.test(source)) result.add("microspline");
  if (/\bxdr\b/.test(source)) result.add("xdr");
  if (/\bxd\b/.test(source)) result.add("xd");
  if (/\bcampagnolo\b|\bn3w\b/.test(source)) result.add("campagnolo");
  if (/\bshimano\s*hg\b|\bhg\s*(?:freehub|body|cassette)\b|\bfreehub\s*hg\b/.test(source)) result.add("hg");
  return result;
}
function bottomBracketStandards(candidate: Candidate): Set<string> {
  const source = [
    optionValue(candidate, /bottom bracket|bb standard|bb shell/i) ?? "",
    labeledValue(selectedText(candidate), "bottom\\s*bracket(?:\\s*(?:standard|shell|type))?|bb\\s*(?:standard|shell|type)") ?? "",
    productText(candidate.product),
  ].join(" ").toLowerCase();
  const result = new Set<string>();
  for (const standard of ["bb86", "bb92", "bb30", "pf30", "t47", "bsa", "bbright", "italian"]) {
    if (new RegExp("\\b" + standard + "\\b", "i").test(source)) result.add(standard);
  }
  return result;
}
function brakeMountStandards(candidate: Candidate): Set<string> {
  const source = [
    optionValue(candidate, /brake.*mount|mount.*brake/i) ?? "",
    labeledValue(selectedText(candidate), "brake\\s*mount(?:\\s*standard)?|caliper\\s*mount") ?? "",
    productText(candidate.product),
  ].join(" ").toLowerCase();
  const result = new Set<string>();
  if (/flat\s*mount/.test(source)) result.add("flat mount");
  if (/post\s*mount/.test(source)) result.add("post mount");
  if (/\bis\s*mount\b|international\s*standard/.test(source)) result.add("is mount");
  return result;
}
function saddleRailStandards(candidate: Candidate): Set<string> {
  const source = [
    optionValue(candidate, /rail|saddle clamp|saddle rail/i) ?? "",
    labeledValue(selectedText(candidate), "saddle\\s*rail(?:\\s*(?:size|standard|profile))?|rail\\s*(?:size|standard|profile)") ?? "",
    productText(candidate.product),
  ].join(" ").toLowerCase();
  const result = new Set<string>();
  const matches = source.matchAll(/\b7\s*[x×]\s*(7|9|10)\b/g);
  for (const match of matches) result.add("7x" + match[1]);
  return result;
}
function pedalThread(candidate: Candidate): string | null {
  const value =
    optionValue(candidate, /pedal.*thread|thread size/i) ??
    labeledValue(selectedText(candidate), "pedal\\s*thread(?:\\s*size)?|thread\\s*size");
  const source = value ?? selectedText(candidate);
  const match = source.match(/\b(9\/16|1\/2)\s*(?:"|in)?/i);
  return match?.[1] ?? null;
}
function tapeOrGripKind(candidate: Candidate): "grips" | "tape" | null {
  const source = selectedText(candidate).toLowerCase();
  if (/grips?/.test(source)) return "grips";
  if (/bar\s*tape|handlebar\s*tape/.test(source)) return "tape";
  return null;
}
function handlebarKind(candidate: Candidate): "drop" | "flat" | null {
  const source = selectedText(candidate).toLowerCase();
  if (/drop\s*(?:bar|handlebar)|road\s*handlebar/.test(source)) return "drop";
  if (/flat\s*(?:bar|handlebar)|riser\s*bar/.test(source)) return "flat";
  return null;
}
function compareSet(
  area: string,
  left: Set<string>,
  right: Set<string>,
  leftName: string,
  rightName: string,
): BikeCompatibilityCheck {
  if (!left.size || !right.size) {
    return {
      area,
      status: "unknown",
      detail: leftName + " and " + rightName + " need matching technical standards recorded in their product specifications.",
    };
  }
  const overlap = [...left].some((value) => right.has(value));
  return {
    area,
    status: overlap ? "match" : "mismatch",
    detail: overlap
      ? leftName + " and " + rightName + " share " + ([...left].find((value) => right.has(value)) ?? "a") + " compatibility."
      : leftName + " and " + rightName + " use different standards (" + [...left].join("/") + " vs " + [...right].join("/") + ").",
  };
}
function compareNumber(
  area: string,
  left: number | null,
  right: number | null,
  leftName: string,
  rightName: string,
  relation: "equal" | "max",
  unit: string,
): BikeCompatibilityCheck {
  if (left === null || right === null) {
    return {
      area,
      status: "unknown",
      detail: "The " + area.toLowerCase() + " cannot be verified because both products do not list the required measurement.",
    };
  }
  const matches = relation === "equal" ? Math.abs(left - right) < 0.15 : right <= left;
  return {
    area,
    status: matches ? "match" : "mismatch",
    detail: matches
      ? leftName + " and " + rightName + " match (" + left + unit + ")."
      : relation === "max"
        ? rightName + " is " + right + unit + ", above the " + leftName + " limit of " + left + unit + "."
        : leftName + " is " + left + unit + ", while " + rightName + " is " + right + unit + ".",
  };
}

function comparePair(a: Candidate, b: Candidate): BikeCompatibilityCheck[] {
  const first = a.stepNumber < b.stepNumber ? a : b;
  const second = a.stepNumber < b.stepNumber ? b : a;
  const key = first.stepNumber + "-" + second.stepNumber;
  const checks: BikeCompatibilityCheck[] = [];

  switch (key) {
    case "1-4":
      checks.push(compareNumber(
        "Steerer clamp diameter", steererDiameter(first), steererDiameter(second),
        "Frameset steerer", "Stem steerer clamp", "equal", " mm",
      ));
      break;
    case "1-5":
      checks.push(compareNumber(
        "Seatpost diameter", seatpostDiameter(first), seatpostDiameter(second),
        "Frameset seat tube", "Seatpost", "equal", " mm",
      ));
      break;
    case "1-7":
      checks.push(compareSet("Frame and wheel size", wheelSizes(first), wheelSizes(second), "Frameset", "Wheelset"));
      checks.push(compareRequiredStandards("Frame and wheel axle standards", axleStandards(first), axleStandards(second)));
      break;
    case "5-6":
      checks.push(compareSet("Saddle rail and seatpost clamp", saddleRailStandards(first), saddleRailStandards(second), "Seatpost clamp", "Saddle rails"));
      break;
    case "1-8": {
      const maxWidth = maximumTireClearanceMm(first);
      const tire = tireDimensions(second);
      if (maxWidth !== null && tire.widthMm !== null) {
        checks.push(compareNumber(
          "Frame tire clearance", maxWidth, tire.widthMm,
          "Frameset maximum tire clearance", "Tire width", "max", " mm",
        ));
      } else {
        checks.push({
          area: "Frame tire clearance",
          status: "unknown",
          detail: "The frame maximum tire clearance or tire width is not listed, so clearance cannot be confirmed.",
        });
      }
      break;
    }
    case "2-4":
      checks.push(compareNumber(
        "Handlebar and stem clamp diameter", barClampDiameter(first), barClampDiameter(second),
        "Handlebar clamp", "Stem bar clamp", "equal", " mm",
      ));
      break;
    case "2-3": {
      const bars = handlebarKind(first);
      const accessories = tapeOrGripKind(second);
      if (
        (bars === "drop" && accessories === "grips") ||
        (bars === "flat" && accessories === "tape")
      ) {
        checks.push({
          area: "Handlebar tape / grips",
          status: "mismatch",
          detail: bars === "drop"
            ? "The selected grips are listed for flat bars, but the selected handlebar is a drop bar."
            : "The selected bar tape is intended for drop bars, but the selected handlebar is a flat or riser bar.",
        });
      } else if (
        (bars === "drop" && accessories === "tape") ||
        (bars === "flat" && accessories === "grips")
      ) {
        checks.push({
          area: "Handlebar tape / grips",
          status: "match",
          detail: "The handlebar shape matches the selected tape or grip type.",
        });
      } else {
        checks.push({
          area: "Handlebar tape / grips",
          status: "unknown",
          detail: "The handlebar shape or tape/grip type is not explicit in the product specifications.",
        });
      }
      break;
    }
    case "7-8": {
      const wheel = wheelSizes(first);
      const tire = tireDimensions(second);
      checks.push(compareSet("Wheel and tire bead-seat diameter", wheel, tire.sizes, "Wheelset", "Tire"));
      break;
    }
    case "7-9":
      checks.push(compareSet("Freehub and cassette interface", freehubStandards(first), freehubStandards(second), "Wheelset freehub", "Groupset cassette"));
      break;
    case "1-9":
      checks.push(compareSet("Bottom bracket standard", bottomBracketStandards(first), bottomBracketStandards(second), "Frameset bottom bracket", "Groupset crank / bottom bracket"));
      checks.push(compareSet("Brake caliper mount", brakeMountStandards(first), brakeMountStandards(second), "Frameset brake mount", "Groupset brake caliper"));
      break;
    case "9-10": {
      const crank = pedalThread(first);
      const pedal = pedalThread(second);
      checks.push(compareSet(
        "Crank and pedal thread",
        new Set(crank ? [crank] : []),
        new Set(pedal ? [pedal] : []),
        "Groupset crank",
        "Pedal",
      ));
      break;
    }
  }
  return checks;
}
function compareBuild(items: Candidate[]): BikeCompatibilityCheck[] {
  const result: BikeCompatibilityCheck[] = [];
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      result.push(...comparePair(items[i], items[j]));
    }
  }
  return result;
}
function reportCompatibility(checks: BikeCompatibilityCheck[]): BikeBuildCompatibility {
  const conflicts = checks.filter((check) => check.status === "mismatch");
  const unknowns = checks.filter((check) => check.status === "unknown");
  const matches = checks.filter((check) => check.status === "match");
  const status: BikeBuildCompatibility["status"] = conflicts.length
    ? "best_match"
    : unknowns.length || !matches.length
      ? "unverified"
      : "compatible";
  let notice: string;
  if (conflicts.length) {
    const details = conflicts.slice(0, 4).map((check) => check.detail).join(" ");
    notice = "No fully compatible in-stock combination was found. The builder selected the closest complete build based on your request while minimizing known conflicts. Shop review is required: " + details;
  } else if (unknowns.length) {
    const areas = [...new Set(unknowns.map((check) => check.area))].slice(0, 4).join(", ");
    notice = "No documented compatibility conflicts were found. However, some connections could not be verified because the catalogue is missing technical specifications (" + areas + "). Ask the shop to confirm these before assembly.";
  } else {
    notice = "The selected parts pass the compatibility checks supported by the specifications in the catalogue. The shop should still confirm final assembly and rider fit.";
  }
  return { status, matches: matches.length, conflicts: conflicts.length, unknowns: unknowns.length, checks, notice };
}

const BIKE_COMPATIBILITY_PEERS: Record<number, number[]> = {
  1: [4, 5, 7, 8, 9],
  2: [3, 4],
  3: [2],
  4: [1, 2],
  5: [1, 6],
  6: [5],
  7: [1, 8, 9],
  8: [1, 7],
  9: [1, 7, 10],
  10: [9],
};

/** Return changed categories and directly connected categories that may need
 * adjustment so the rest of the customer's build can remain exactly as chosen. */
export function bikeCompatibilityRelatedSteps(stepNumbers: Iterable<number>): Set<number> {
  const related = new Set<number>();
  for (const stepNumber of stepNumbers) {
    related.add(stepNumber);
    for (const peer of BIKE_COMPATIBILITY_PEERS[stepNumber] ?? []) related.add(peer);
  }
  return related;
}

export function resolveCompatibleBikeBuild(
  steps: BuilderStep[],
  preferred: Map<number, PreferredBikeSelection>,
  prompt: string,
  budgetCents: number | null,
  pricePriority: "cheapest" | "most_expensive" | null = null,
  intent: BikeBuildIntent = inferBikeIntent(prompt),
  suppliedFit?: Partial<BikeRiderFit> | null,
  preserveStepNumbers: ReadonlySet<number> = new Set<number>(),
  favorPreferred = false,
): {
  selections: ResolvedBikeSelection[];
  totalCents: number;
  compatibility: BikeBuildCompatibility;
} | null {
  const orderedSteps = [...steps].sort((a, b) => a.stepNumber - b.stepNumber);
  const fit = resolveBikeRiderFit(prompt, suppliedFit);
  const effectivePricePriority = pricePriority ??
    (intent.pricePreference === "lowest_cost" ? "cheapest" : null);
  let beam: PartialBuild[] = [{
    items: [], conflicts: 0, unknowns: 0, matches: 0, preference: 0, totalCents: 0,
  }];

  for (const step of orderedSteps) {
    const candidates = makeCandidates(
      step,
      preferred.get(step.stepNumber),
      prompt,
      effectivePricePriority,
      intent,
      fit,
      preserveStepNumbers.has(step.stepNumber),
      favorPreferred,
    );
    if (!candidates.length) return null;
    const expanded: PartialBuild[] = [];
    for (const partial of beam) {
      for (const candidate of candidates) {
        const totalCents = partial.totalCents + Math.round(candidate.product.price * 100);
        if (budgetCents !== null && totalCents > budgetCents) continue;
        const newChecks = partial.items.flatMap((item) => comparePair(item, candidate));
        expanded.push({
          items: [...partial.items, candidate],
          conflicts: partial.conflicts + newChecks.filter((check) => check.status === "mismatch").length,
          unknowns: partial.unknowns + newChecks.filter((check) => check.status === "unknown").length,
          matches: partial.matches + newChecks.filter((check) => check.status === "match").length,
          preference: partial.preference + candidate.preference,
          totalCents,
        });
      }
    }
    if (!expanded.length) return null;
    expanded.sort((a, b) => {
      const compatibilityOrder =
        a.conflicts - b.conflicts ||
        a.unknowns - b.unknowns ||
        b.matches - a.matches;
      if (compatibilityOrder !== 0) return compatibilityOrder;

      // Compatibility is the first constraint. Explicit price optimization
      // only applies after comparing builds in the same compatibility tier.
      if (effectivePricePriority === "cheapest") {
        return a.totalCents - b.totalCents || b.preference - a.preference;
      }
      if (effectivePricePriority === "most_expensive") {
        return b.totalCents - a.totalCents || b.preference - a.preference;
      }
      return b.preference - a.preference || a.totalCents - b.totalCents;
    });
    beam = expanded.slice(0, 96);
  }

  const best = beam[0];
  const compatibility = reportCompatibility(compareBuild(best.items));
  const selections = best.items.map((candidate) => ({
    stepNumber: candidate.stepNumber,
    productId: candidate.product.id,
    product: candidate.product,
    axisValues: candidate.axisValues,
    reason: !candidate.preferredProduct
      ? "Alternative part selected to improve overall compatibility while staying close to your riding request."
      : !candidate.preferredVariant
        ? "Available variation selected to better suit the complete build."
        : candidate.reason,
  }));
  return { selections, totalCents: best.totalCents, compatibility };
}
