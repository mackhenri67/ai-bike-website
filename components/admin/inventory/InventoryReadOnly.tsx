"use client";

import { useMemo, useState } from "react";
import type { CategoryRow, ProductRow } from "@/lib/data/types";
import styles from "./InventoryReadOnly.module.css";

function stockLabel(stock: number) {
  if (stock <= 0) return "Out of stock";
  if (stock <= 5) return "Low stock";
  return "In stock";
}
function stockClass(stock: number) {
  if (stock <= 0) return styles.out;
  if (stock <= 5) return styles.low;
  return styles.available;
}

export default function InventoryReadOnly({
  products, categories, error,
}: {
  products: ProductRow[]; categories: CategoryRow[]; error?: string | null;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return products.filter((product) => {
      if (category !== "all" && product.category_id !== category) return false;
      return !term || [product.name, product.sku ?? "", product.category?.name ?? ""].join(" ").toLowerCase().includes(term);
    });
  }, [products, query, category]);
  const low = products.filter((item) => Number(item.stock) > 0 && Number(item.stock) <= 5).length;
  const out = products.filter((item) => Number(item.stock) <= 0).length;

  return (
    <section className={styles.panel}>
      <div className={styles.stats}>
        <div><span>Active products</span><strong>{products.length}</strong></div>
        <div><span>Low stock</span><strong>{low}</strong></div>
        <div><span>Out of stock</span><strong>{out}</strong></div>
      </div>
      <div className={styles.toolbar}>
        <label><span>Search inventory</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Product name or SKU" /></label>
        <label><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All categories</option>{categories.filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {!error && visible.length === 0 ? <div className={styles.empty}><strong>No matching products</strong><span>Try another product name or category.</span></div> : null}
      {visible.length > 0 ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Product</th><th>SKU</th><th>Available variations</th><th>Stock</th><th>Availability</th></tr></thead>
            <tbody>
              {visible.map((product) => {
                const variants = (product.product_variants ?? []).filter((variant) => !variant.retired && variant.available);
                return (
                  <tr key={product.id}>
                    <td><strong>{product.name}</strong><span>{product.category?.name ?? "Uncategorized"}</span></td>
                    <td>{product.sku || "—"}</td>
                    <td>
                      {variants.length ? <div className={styles.variants}>{variants.map((variant) => {
                        const description = Object.entries(variant.options ?? {}).map(([key, value]) => key + ": " + value).join(" · ") || [variant.size, variant.color].filter(Boolean).join(" · ") || variant.name || "Standard";
                        return <span key={variant.id}>{description} <b>{variant.stock} available</b></span>;
                      })}</div> : <span className={styles.noVariants}>Standard item</span>}
                    </td>
                    <td><strong>{product.stock}</strong></td>
                    <td><span className={stockClass(Number(product.stock))}>{stockLabel(Number(product.stock))}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className={styles.footer}>Stock quantities are for reference. Only administrators can edit products, prices, or stock levels.</p>
    </section>
  );
}
