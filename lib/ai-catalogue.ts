import type { BuilderStep, BuilderProduct } from "@/lib/data/customer/bike-builder";

type CompactVariant = {
  id: string;
  options: Record<string, string>;
  price: number;
  stock: number;
};

/**
 * Build an intent-aware catalogue shortlist for the AI provider.
 * The AI chooses products and a live variant ID; the server rechecks both
 * against the full catalogue before resolving the complete compatible build.
 */
export function compactAiCatalogue(
  steps: BuilderStep[],
  prompt: string,
  maxBytes = 8_000,
  additionalTerms: string[] = [],
) {
  const terms = [...new Set([
    ...(prompt.toLowerCase().match(/[a-z0-9-]{3,}/g) ?? []),
    ...additionalTerms.map((term) => term.toLowerCase()),
  ])];

  const rankText = (value: string) =>
    terms.reduce((score, term) => score + (value.includes(term) ? 1 : 0), 0);

  const compact = (
    product: BuilderProduct,
    variantLimit = 6,
    includeSpecs = true,
  ) => {
    const rankedVariants = (product.variants ?? [])
      .filter((variant) => variant.available && variant.stock > 0)
      .map((variant) => ({
        variant,
        options: Object.fromEntries(
          Object.entries(variant.options ?? {})
            .slice(0, 4)
            .map(([label, value]) => [label.slice(0, 32), value.slice(0, 48)]),
        ),
      }))
      .sort((a, b) => {
        const aText = Object.values(a.options).join(" ").toLowerCase();
        const bText = Object.values(b.options).join(" ").toLowerCase();
        return rankText(bText) - rankText(aText) ||
          a.variant.price - b.variant.price ||
          a.variant.id.localeCompare(b.variant.id);
      });
    const pickedVariants: typeof rankedVariants = [];
    const seenVariantSignatures = new Set<string>();
    const technicalLabels = /size|frame|diameter|clamp|steerer|axle|wheel|thread|freehub|driver|width/i;
    for (const entry of rankedVariants) {
      const technicalOptions = Object.entries(entry.options)
        .filter(([label]) => technicalLabels.test(label))
        .sort(([a], [b]) => a.localeCompare(b));
      const signature = technicalOptions.length
        ? JSON.stringify(technicalOptions)
        : JSON.stringify(Object.entries(entry.options).sort(([a], [b]) => a.localeCompare(b)));
      if (seenVariantSignatures.has(signature)) continue;
      seenVariantSignatures.add(signature);
      pickedVariants.push(entry);
      if (pickedVariants.length >= variantLimit) break;
    }
    const variants = pickedVariants.map(({ variant, options }) => ({
      id: variant.id,
      options,
      price: variant.price,
      stock: variant.stock,
    } satisfies CompactVariant));

    return {
      id: product.id,
      name: product.name.slice(0, 100),
      description: (product.description ?? "").slice(0, 220),
      price: product.price,
      specs: includeSpecs ? JSON.stringify(product.specs ?? {}).slice(0, 280) : "",
      variants,
    };
  };

  const rank = (product: BuilderProduct) => {
    const searchable = `${product.name} ${JSON.stringify(product.specs ?? {})} ${product.description ?? ""}`.toLowerCase();
    return rankText(searchable);
  };

  const candidates = steps.map((step) =>
    [...step.products].sort(
      (a, b) =>
        rank(b) - rank(a) ||
        a.price - b.price ||
        a.id.localeCompare(b.id),
    ),
  );

  // Start with the lowest-priced in-stock choice in every category, then add
  // intent-matching alternatives so the model is not forced into a cheap pick.
  const catalogue = steps.map((step) => {
    const cheapest = [...step.products].sort(
      (a, b) => a.price - b.price || a.id.localeCompare(b.id),
    )[0];
    return {
      stepNumber: step.stepNumber,
      category: step.name.slice(0, 60),
      products: cheapest ? [compact(cheapest, 10)] : [],
    };
  });

  const bytes = () => Buffer.byteLength(JSON.stringify(catalogue), "utf8");
  const reduceVariantRows = (limit: number) => {
    for (const step of catalogue) {
      for (const product of step.products) product.variants = product.variants.slice(0, limit);
    }
  };

  if (bytes() > maxBytes) reduceVariantRows(6);
  if (bytes() > maxBytes) reduceVariantRows(4);
  if (bytes() > maxBytes) {
    for (const step of catalogue) {
      for (const product of step.products) product.specs = "";
    }
  }
  if (bytes() > maxBytes) reduceVariantRows(2);
  if (bytes() > maxBytes) return null;

  // Add up to seven relevant alternatives per category, with a few live
  // variants each. Drop an addition rather than ever exceeding the payload cap.
  for (let round = 0; round < 7; round += 1) {
    for (let index = 0; index < catalogue.length; index += 1) {
      const target = catalogue[index];
      const candidate = candidates[index].find(
        (product) => !target.products.some((item) => item.id === product.id),
      );
      if (!candidate) continue;

      const item = compact(candidate, 3, false);
      target.products.push(item);
      if (bytes() > maxBytes) target.products.pop();
    }
  }

  return catalogue;
}
