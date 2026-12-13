type CatalogueRow = Record<string, unknown>;

const STOP_WORDS = new Set([
  "about", "after", "again", "also", "are", "available", "because", "bike", "bikes",
  "can", "could", "does", "have", "hello", "help", "how", "into", "just", "like",
  "looking", "much", "need", "please", "product", "products", "recommend", "recommended",
  "recommendation", "reccomend", "reccommend", "show", "that", "them", "there", "this",
  "those", "what", "when", "where", "which", "with", "would", "your", "you", "site",
]);

const ACCESSORY_ITEM_SIGNALS =
  /\b(helmet|glove|eyewear|sunglass|jersey|shorts|sock|shoe|bottle|cage|pump|light|lamp|bell|lock|bag|rack|mudguard|fender|reflector|computer|gps|mount|tool|repair kit|multi-tool|multitool|hydration|cleaning|lubricant|lube|kickstand|mirror|horn|guard|raincoat|jacket|vest|cap|hat|sleeve|glasses)\b/i;
const ACCESSORY_CATEGORY_SIGNALS =
  /\b(apparel|clothing|safety|protection|protective|hydration|lighting|tools?|maintenance|gear|accessor(?:y|ies))\b/i;

function getText(value: unknown): string {
  if (typeof value === "string") return value.toLowerCase();
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(getText).join(" ");
  if (value && typeof value === "object") return Object.values(value).map(getText).join(" ");
  return "";
}

function getCategory(row: CatalogueRow): string {
  const raw = row.category;
  const category = Array.isArray(raw) ? raw[0] : raw;
  if (!category || typeof category !== "object") return "";
  const record = category as Record<string, unknown>;
  return `${getText(record.name)} ${getText(record.slug)}`;
}

function searchTokens(searchText: string): string[] {
  const raw = searchText.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const expanded = raw
    .filter((term) => !STOP_WORDS.has(term) && !/^\d+$/.test(term))
    .flatMap((term) => {
      if (term.endsWith("ies") && term.length > 4) return [term, term.slice(0, -3) + "y"];
      if (term.endsWith("s") && term.length > 4) return [term, term.slice(0, -1)];
      return [term];
    });
  return [...new Set(expanded)].slice(0, 16);
}

function scoreRow(row: CatalogueRow, terms: string[], broadAccessoryRequest: boolean): number {
  const name = getText(row.name);
  const category = getCategory(row);
  const description = getText(row.description);
  const tagline = getText(row.tagline);
  const specifications = getText(row.specs);
  const allText = `${name} ${category} ${description} ${tagline} ${specifications}`;
  let score = 0;

  for (const term of terms) {
    if (name.includes(term)) score += 14;
    if (category.includes(term)) score += 8;
    if (tagline.includes(term)) score += 5;
    if (description.includes(term)) score += 4;
    if (specifications.includes(term)) score += 3;
  }

  if (broadAccessoryRequest) {
    if (/accessor/.test(category)) score += 20;
    else if (ACCESSORY_CATEGORY_SIGNALS.test(category)) score += 8;
    if (ACCESSORY_ITEM_SIGNALS.test(name)) score += 10;
    else if (ACCESSORY_ITEM_SIGNALS.test(allText)) score += 4;
    if (terms.some((term) => name.includes(term))) score += 18;
  }

  const variants = Array.isArray(row.product_variants) ? row.product_variants : [];
  const hasVariantStock = variants.some((variant) => {
    if (!variant || typeof variant !== "object") return false;
    const item = variant as Record<string, unknown>;
    return item.retired !== true && item.available !== false && Number(item.stock) > 0;
  });
  const hasProductStock = !variants.length && Number(row.stock) > 0;
  if (hasVariantStock || hasProductStock) score += 1;

  return score;
}

/** Ranks a bounded active catalogue against the full conversation, not just product names. */
export function rankCatalogueRows(rows: CatalogueRow[], searchText: string): CatalogueRow[] {
  const terms = searchTokens(searchText);
  const broadAccessoryRequest = /\b(?:accessor\w*|accesor\w*|cycling gear)\b/i.test(searchText);
  return rows
    .map((row, index) => ({ row, index, score: scoreRow(row, terms, broadAccessoryRequest) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ row }) => row);
}
