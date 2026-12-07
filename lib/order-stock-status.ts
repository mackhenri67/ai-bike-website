export type StockStatus = "healthy" | "warning" | "low" | "out";

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  healthy: "Healthy",
  warning: "Warning",
  low: "Low stock",
  out: "Out of stock",
};

/**
 * Matches the admin inventory thresholds: fewer than five units is low stock.
 * The warning band gives admins an earlier signal before an item reaches that
 * existing low-stock threshold.
 */
export function getStockStatus(
  stock: number | null | undefined,
): StockStatus | null {
  if (typeof stock !== "number" || !Number.isFinite(stock) || stock < 0) {
    return null;
  }

  if (stock === 0) return "out";
  if (stock < 5) return "low";
  if (stock < 10) return "warning";
  return "healthy";
}
