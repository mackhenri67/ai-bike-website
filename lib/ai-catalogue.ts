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
  additionalTerms: string[] = [],
) {
  const terms = [...new Set([
    ...(prompt.toLowerCase().match(/[a-z0-9-]{3,}/g) ?? []),
    ...additionalTerms.map((term) => term.toLowerCase()),
  ])];

  const compact = (
    product: BuilderProduct,
    includeSpecs = true,
  ) => ({
    id: product.id,
    name: product.name.slice(0, 100),
    description: (product.description ?? "").slice(0, 180),
    price: product.price,
    specs: includeSpecs
      ? JSON.stringify(product.specs ?? {}).slice(0, 240)
      : "",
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

  // Variations are deliberately resolved server-side against full live stock.
  if (bytes() > maxBytes) {
    for (const step of catalogue) {
      for (const product of step.products) product.specs = "";
    }
  }
  if (bytes() > maxBytes) return null;

  // Add relevant alternatives round-robin without exceeding the provider
  // budget. Each additional product is compacted to the current payload tier.
  for (let round = 0; round < 5; round += 1) {
    for (let index = 0; index < catalogue.length; index += 1) {
      const target = catalogue[index];
      const candidate = candidates[index].find(
        (product) => !target.products.some((item) => item.id === product.id),
      );
      if (!candidate) continue;

      const item = compact(candidate, false);
      target.products.push(item);
      if (bytes() > maxBytes) target.products.pop();
    }
  }

  return catalogue;
}
