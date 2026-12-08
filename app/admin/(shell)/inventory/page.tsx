import type { Metadata } from "next";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { listProducts } from "@/lib/data/admin/products";
import { listCategories } from "@/lib/data/admin/categories";
import InventoryReadOnly from "@/components/admin/inventory/InventoryReadOnly";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inventory | LNR Cycle Center" };

export default async function StaffInventoryPage() {
  await requireAdminOrStaff();
  const [products, categories] = await Promise.all([listProducts(), listCategories()]);
  return (
    <section className={styles.page}>
      <header>
        <p className={styles.eyebrow}>STOCK LOOKUP</p>
        <h1 className={styles.title}>Inventory</h1>
        <p className={styles.description}>Check product and variation availability before confirming an order. This workspace is read-only.</p>
      </header>
      <InventoryReadOnly products={(products.data ?? []).filter((product) => product.status === "active")} categories={categories.data ?? []} error={products.error ?? categories.error} />
    </section>
  );
}
