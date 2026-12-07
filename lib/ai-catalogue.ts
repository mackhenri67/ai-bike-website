import type { BuilderStep, BuilderProduct } from "@/lib/data/customer/bike-builder";

/**
 * Build a compact, request-specific shortlist for the AI provider.
 *
 * Variant rows can be numerous, so their payload is reduced progressively
 * before the complete-build shortlist is rejected. The live catalogue is
 * never mutated; the API re-reads it when validating the AI response.
 */
export function compactAiCatalogue(
  steps: BuilderStep[],
  prompt: string,
  maxBytes = 8_000,
) {
  const terms = [...new Set(prompt.toLowerCase().match(/[a-z0-9-]{3,}/g) ?? [])];

  const compact = (
    product: BuilderProduct,
    variantLimit = 4,
    includeSpecs = true,
  ) => ({
    id: product.id,
    name: product.name.slice(0, 100),
    price: product.price,
    specs: includeSpecs
      ? JSON.stringify(product.specs ?? {}).slice(0, 160)
      : "",
    variants: (product.variants ?? [])
      .filter((variant) => variant.available && variant.stock > 0)
      .slice(0, variantLimit)
      .map((variant) => ({
        options: Object.fromEntries(
          Object.entries(variant.options ?? {})
            .slice(0, 4)
            .map(([label, value]) => [label.slice(0, 32), value.slice(0, 48)]),
        ),
        price: variant.price,
        stock: variant.stock,
      })),
  });

  const rank = (product: BuilderProduct) => {
    const searchable = `${product.name} ${JSON.stringify(product.specs ?? {})} ${product.description ?? ""}`.toLowerCase();
    return terms.reduce(
      (score, term) => score + (searchable.includes(term) ? 1 : 0),
      0,
    );
  };

  const candidates = steps.map((step) =>
    [...step.products].sort(
      (a, b) =>
        rank(b) - rank(a) ||
        a.price - b.price ||
        a.id.localeCompare(b.id),
    ),
  );

  // Keep the cheapest in-stock product for every step so the AI can always
  // consider a complete build, even when the rest of the catalogue is large.
  const catalogue = steps.map((step) => {
    const cheapest = [...step.products].sort(
      (a, b) => a.price - b.price || a.id.localeCompare(b.id),
    )[0];
    return {
      stepNumber: step.stepNumber,
      category: step.name.slice(0, 60),
      products: cheapest ? [compact(cheapest)] : [],
    };
  });

  const bytes = () => Buffer.byteLength(JSON.stringify(catalogue), "utf8");

  // First reduce variation rows. The API still has the complete live product
  // data and performs final variation/stock selection on the server.
  const reduceVariants = (limit: number) => {
    for (const step of catalogue) {
      for (const product of step.products) {
        product.variants = product.variants.slice(0, limit);
      }
    }
  };

  if (bytes() > maxBytes) reduceVariants(2);
  if (bytes() > maxBytes) reduceVariants(1);

  // If variation metadata alone is unusually large, remove specs before
  // dropping variations altogether.
  if (bytes() > maxBytes) {
    for (const step of catalogue) {
      for (const product of step.products) product.specs = "";
    }
  }
  if (bytes() > maxBytes) reduceVariants(0);
  if (bytes() > maxBytes) return null;

  // Add relevant alternatives round-robin without exceeding the provider
  // budget. Each additional product is compacted to the current payload tier.
  for (let round = 0; round < 3; round += 1) {
    for (let index = 0; index < catalogue.length; index += 1) {
      const target = catalogue[index];
      const candidate = candidates[index].find(
        (product) => !target.products.some((item) => item.id === product.id),
      );
      if (!candidate) continue;

      const item = compact(candidate, 1, false);
      target.products.push(item);
      if (bytes() > maxBytes) target.products.pop();
    }
  }

  return catalogue;
}
