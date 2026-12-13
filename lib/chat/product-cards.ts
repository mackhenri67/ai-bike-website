import { RECOMMENDATION_BUDGET_PENDING_MARKER, RECOMMENDATION_FOLLOWUP_PENDING_MARKER } from "./recommendation-flow";

export type ChatProductCard = {
  id: string;
  slug: string;
  name: string;
  pricePHP: number;
  imageUrl: string;
};

const MARKER = "[[LNR_PRODUCT_CARDS:";

export function parseProductCardMessage(body: string): {
  text: string;
  products: ChatProductCard[];
} {
  const visibleBody = body.replaceAll(RECOMMENDATION_FOLLOWUP_PENDING_MARKER, "").replaceAll(RECOMMENDATION_BUDGET_PENDING_MARKER, "").trim();
  const start = visibleBody.lastIndexOf(MARKER);
  if (start < 0) return { text: visibleBody, products: [] };

  const cleanText = visibleBody.slice(0, start).trim();
  const end = visibleBody.indexOf("]]", start + MARKER.length);
  if (end < 0) return { text: cleanText, products: [] };

  try {
    const value: unknown = JSON.parse(visibleBody.slice(start + MARKER.length, end));
    if (!value || typeof value !== "object" || !("products" in value) || !Array.isArray(value.products)) {
      return { text: cleanText, products: [] };
    }

    const products = value.products.flatMap((item): ChatProductCard[] => {
      if (!item || typeof item !== "object") return [];
      const candidate = item as Record<string, unknown>;
      const id = typeof candidate.id === "string" ? candidate.id : "";
      const slug = typeof candidate.slug === "string" ? candidate.slug : "";
      const name = typeof candidate.name === "string" ? candidate.name.trim().slice(0, 120) : "";
      const imageUrl = typeof candidate.imageUrl === "string" ? candidate.imageUrl : "";
      const pricePHP = Number(candidate.pricePHP);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
        !slug || slug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug) ||
        !name || !Number.isFinite(pricePHP) || pricePHP < 0
      ) return [];
      try {
        const parsedUrl = new URL(imageUrl);
        if (parsedUrl.protocol !== "https:") return [];
      } catch {
        return [];
      }
      return [{ id, slug, name, pricePHP, imageUrl }];
    });

    return { text: cleanText, products: products.slice(0, 2) };
  } catch {
    return { text: cleanText, products: [] };
  }
}

export function stripProductCardPayload(body: string): string {
  const visibleBody = body.replaceAll(RECOMMENDATION_FOLLOWUP_PENDING_MARKER, "").replaceAll(RECOMMENDATION_BUDGET_PENDING_MARKER, "").trim();
  const start = visibleBody.lastIndexOf(MARKER);
  return start < 0 ? visibleBody : visibleBody.slice(0, start).trim();
}
