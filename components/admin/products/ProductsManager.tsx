"use client";
import RecordPreviewButton from "@/components/admin/RecordPreviewButton";
import type { RetailerReference } from "./retailer-options";
import { getStockStatus, STOCK_STATUS_LABELS, type StockStatus } from "@/lib/order-stock-status";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { getAdminBrowserClient } from "@/lib/supabase/client";
import {
  type CategoryRow,
  type ProductInput,
  type ProductRow,
  type ProductStatus,
} from "@/lib/data/types";
import {
  saveProductAction,
  deleteProductAction,
} from "@/app/admin/(shell)/products/actions";
import ProductFormModal, { type ProductFormPayload } from "./ProductFormModal";
import styles from "./ProductsManager.module.css";
import {
  ImageIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "./icons";

type ModalState =
  | { mode: "add" }
  | { mode: "edit"; product: ProductRow }
  | null;

type ProductSortOption = "default" | "name-asc" | "name-desc" | "price-asc" | "price-desc" | "stock-asc" | "stock-desc" | "newest" | "oldest";

const PRODUCT_SORT_OPTIONS: { value: ProductSortOption; label: string }[] = [
  { value: "default", label: "Default order" },
  { value: "name-asc", label: "Name: A to Z" },
  { value: "name-desc", label: "Name: Z to A" },
  { value: "price-asc", label: "Price: Low to high" },
  { value: "price-desc", label: "Price: High to low" },
  { value: "stock-asc", label: "Stock: Low to high" },
  { value: "stock-desc", label: "Stock: High to low" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
];

type ProductsManagerProps = {
  references?: RetailerReference[];
  initialProducts: ProductRow[];
  categories: CategoryRow[];
  error?: string | null;
  readOnly?: boolean;
};

const STATUS_LABELS: Record<ProductStatus, string> = {
  draft: "Draft",
  active: "Active",
  inactive: "Inactive",
  archived: "Archived",
};

const STOCK_LEGEND: { status: StockStatus; label: string }[] = [
  { status: "healthy", label: "Healthy" },
  { status: "warning", label: "Warning" },
  { status: "low", label: "Low stock" },
  { status: "out", label: "Out of stock" },
];

/* Table column widths: Image 15% / Name 25% / Price 15% / Stock 15% /
   Status 15% / Actions 15%. */
const COLUMN_WIDTHS = [15, 25, 15, 15, 15, 15];
const READ_ONLY_COLUMN_WIDTHS = [14, 31, 15, 15, 15, 10];

function formatPeso(value: number): string {
  return `₱${value.toLocaleString("en-US")}`;
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function productThumbnail(product: ProductRow): string | null {
  const images = [...(product.product_images ?? [])].sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  return (
    images.find((image) => image.is_primary)?.url ?? images[0]?.url ?? null
  );
}

function categoryName(
  categories: CategoryRow[],
  categoryId: string | null,
): string {
  return categories.find((category) => category.id === categoryId)?.name ?? "";
}

export default function ProductsManager({
  initialProducts,
  references = [],
  categories,
  error: initialError,
  readOnly = false,
}: ProductsManagerProps) {
  const router = useRouter();
  const [products, setProducts] = useState<ProductRow[]>(initialProducts);
  const [pageError, setPageError] = useState<string | null>(
    initialError ?? null,
  );
  const [modal, setModal] = useState<ModalState>(null);
  const [deleting, setDeleting] = useState<ProductRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<ProductSortOption>("default");
  const [sortOpen, setSortOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const slugEdited = useRef(false);

  useEffect(() => {
    if (!sortOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!sortMenuRef.current?.contains(event.target as Node)) setSortOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [sortOpen]);

  const searchTerm = query.trim().toLowerCase();
  const filteredProducts = products.filter((product) => {
    if (categoryFilter && product.category_id !== categoryFilter) return false;
    if (!searchTerm) return true;
    const haystack = [
      product.name,
      product.sku,
      product.description,
      product.slug,
      categoryName(categories, product.category_id),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(searchTerm);
  });

  const visibleProducts = [...filteredProducts].sort((a, b) => {
    switch (sortBy) {
      case "name-asc":
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      case "name-desc":
        return b.name.localeCompare(a.name, undefined, { sensitivity: "base" });
      case "price-asc":
        return Number(a.price) - Number(b.price);
      case "price-desc":
        return Number(b.price) - Number(a.price);
      case "stock-asc":
        return Number(a.stock) - Number(b.stock);
      case "stock-desc":
        return Number(b.stock) - Number(a.stock);
      case "newest":
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      case "oldest":
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      default:
        return 0;
    }
  });
  const currentSortLabel = PRODUCT_SORT_OPTIONS.find((option) => option.value === sortBy)?.label ?? "Default order";

  const uploadImageToStorage = async (file: File): Promise<string | null> => {
    const client = getAdminBrowserClient();
    if (!client) {
      return null;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    const path = `products/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}-${safeName}`;
    const { data, error } = await client.storage
      .from("images")
      .upload(path, file, {
        contentType: file.type || "image/*",
        cacheControl: "3600",
        upsert: false,
      });
    if (error) {
      return null;
    }
    const { data: urlData } = client.storage
      .from("images")
      .getPublicUrl(data.path);
    return urlData.publicUrl;
  };

  const openAdd = () => {
    slugEdited.current = false;
    setModal({ mode: "add" });
  };

  const openEdit = (product: ProductRow) => {
    slugEdited.current = true;
    setModal({ mode: "edit", product });
  };

  const closeModal = () => {
    setModal(null);
  };

  const handleThumbnailUpload = async (file: File): Promise<string | null> => {
    setSubmitting(true);
    const url = await uploadImageToStorage(file);
    setSubmitting(false);
    return url;
  };

  const handleGalleryUpload = async (files: File[]): Promise<string[]> => {
    setSubmitting(true);
    const urls: string[] = [];
    for (const file of files) {
      const url = await uploadImageToStorage(file);
      if (url) urls.push(url);
    }
    setSubmitting(false);
    return urls;
  };

  const buildPayload = (
    payload: ProductFormPayload,
    product: ProductRow | null,
  ): ProductInput => {
    const images = [payload.thumbnail, ...payload.images].filter(Boolean);
    const variants = payload.variants.filter(
      (variant) => Object.keys(variant.options).length > 0,
    );
    const variantStock = variants.reduce(
      (sum, variant) => sum + (variant.available ? (Math.floor(Number(variant.stock)) || 0) : 0),
      0,
    );
    const specsList = payload.specs
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    return {
      id: product?.id ?? null,
      expected_stock: product?.stock,
      category_id: payload.categoryId || null,
      name: payload.name,
      slug: payload.slug || slugify(payload.name),
      sku: payload.sku || null,
      description: payload.description || null,
      tagline: payload.tagline
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      specs: specsList,
      price: Number(payload.price) || 0,
      compare_at_price: payload.compareAtPrice
        ? Number(payload.compareAtPrice)
        : null,
      cost: payload.cost ? Number(payload.cost) : null,
      stock:
        variants.length > 0
          ? variantStock
          : Math.floor(Number(payload.stock)) || 0,
      status:
        payload.available && Number(payload.stock) > 0
          ? "active"
          : payload.status,
      is_featured: payload.isFeatured,
      is_new_arrival: payload.isNewArrival,
      sort_order: 0,
      images: images.map((url) => ({ url, alt: null })),
      variants: variants.map((variant) => ({
        id: variant.id,
        expected_stock: variant.expectedStock,
        options: variant.options,
        sku: variant.sku || null,
        size: variant.size || null,
        color: variant.color || null,
        price: Number(variant.price) || 0,
        stock: Math.floor(Number(variant.stock)) || 0,
        available: variant.available,
      })),
    };
  };

  const handleSave = async (payload: ProductFormPayload) => {
    const product = modal?.mode === "edit" ? modal.product : null;
    setSubmitting(true);
    const result = await saveProductAction(buildPayload(payload, product));
    setSubmitting(false);
    if (!result.error) {
      closeModal();
      setPageError(null);
      router.refresh();
    }
    return result;
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setSubmitting(true);
    const result = await deleteProductAction(deleting.id);
    setSubmitting(false);
    setDeleting(null);
    if (result.error) {
      setPageError(result.error);
      return;
    }
    setPageError(null);
    router.refresh();
  };

  return (
    <div className={styles.card}>
      {/* --- Card header --- */}
      <div className={styles.header}>
        <h2 className={styles.heading}>{readOnly ? "Product Catalogue" : "Product Inventory"}</h2>
        {!readOnly ? (
          <button type="button" className={styles.addButton} onClick={openAdd}>
            <PlusIcon size={18} />
            Add Product
          </button>
        ) : null}
      </div>

      {pageError ? (
        <p role="alert" className={styles.pageError}>
          {pageError}
        </p>
      ) : null}

      {/* --- Filter toolbar: category dropdown + search --- */}
      <div className={styles.toolbar}>
        <div className={styles.selectWrap}>
          <select
            className={styles.categorySelect}
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            aria-label="Filter products by category"
          >
            <option value="">All Categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.search}>
          <SearchIcon size={16} className={styles.searchIcon} />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search products…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search products"
          />
        </div>

        <div className={styles.sortControl} ref={sortMenuRef}>
          <button
            type="button"
            className={styles.sortButton}
            onClick={() => setSortOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={sortOpen}
          >
            <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 5h12M6.5 10h7M9 15h2" />
            </svg>
            <span>Sort by</span>
            <span className={styles.sortCurrent}>{currentSortLabel}</span>
            <svg className={sortOpen ? styles.sortChevronOpen : styles.sortChevron} viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </button>
          {sortOpen ? (
            <div className={styles.sortMenu} role="menu" aria-label="Sort products">
              {PRODUCT_SORT_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortBy === option.value}
                  className={sortBy === option.value ? styles.sortOptionActive : styles.sortOption}
                  onClick={() => {
                    setSortBy(option.value);
                    setSortOpen(false);
                  }}
                >
                  <span>{option.label}</span>
                  {sortBy === option.value ? <span aria-hidden="true">✓</span> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.stockLegend} aria-label="Product inventory stock status">
        <span className={styles.stockLegendTitle}>Stock status:</span>
        {STOCK_LEGEND.map((entry) => (
          <span className={styles.stockLegendItem} key={entry.status}>
            <span
              aria-hidden="true"
              className={styles.stockDot}
              data-stock-status={entry.status}
            />
            <span>{entry.label}</span>
          </span>
        ))}
      </div>

      {/* --- Product table --- */}
      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              {(readOnly
                ? ["Product", "Name", "Price", "Stock", "Status", "View"]
                : ["Product", "Name", "Price", "Stock", "Status", "Actions"]
              ).map(
                (column, index) => (
                  <th
                    key={column}
                    scope="col"
                    className={styles.th}
                    style={{ width: `${(readOnly ? READ_ONLY_COLUMN_WIDTHS : COLUMN_WIDTHS)[index]}%` }}
                  >
                    {column}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {visibleProducts.length > 0 ? (
              visibleProducts.map((product) => {
                const thumbnail = productThumbnail(product);
                return (
                  <tr key={product.id} className={styles.tr}>
                    <td className={styles.td}>
                      <div className={styles.thumbCell}>
                        {thumbnail ? (
                          <div className={styles.thumb}>
                            <Image
                              src={thumbnail}
                              alt=""
                              fill
                              sizes="48px"
                              unoptimized
                            />
                          </div>
                        ) : (
                          <div className={styles.thumbPlaceholder}>
                            <ImageIcon size={22} />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className={styles.td}>
                      <div className={styles.nameCell}>
                        <span className={styles.productName}>
                          {product.name}
                        </span>
                        <span className={styles.productDesc}>
                          {[
                            product.sku,
                            categoryName(categories, product.category_id),
                          ]
                            .filter(Boolean)
                            .join(" · ") || product.description}
                        </span>
                      </div>
                    </td>
                    <td className={styles.td}>{formatPeso(product.price)}</td>
                    <td className={styles.td}>
                      <span className={styles.stockCell}>
                        <span
                          className={styles.stockDot}
                          data-stock-status={getStockStatus(product.stock) ?? "out"}
                          title={`Current stock: ${STOCK_STATUS_LABELS[getStockStatus(product.stock) ?? "out"]} (${product.stock} available)`}
                          role="img"
                          aria-label={`Current stock: ${STOCK_STATUS_LABELS[getStockStatus(product.stock) ?? "out"]}, ${product.stock} available`}
                        />
                        <span>{product.stock}</span>
                      </span>
                    </td>
                    <td className={styles.td}>
                      <span
                        className={`${styles.statusBadge} ${
                          product.status === "active"
                            ? styles.statusAvailable
                            : styles.statusUnavailable
                        }`}
                      >
                        {STATUS_LABELS[product.status]}
                      </span>
                    </td>
                    <td className={styles.td}>
                      <div className={styles.actionsCell}>
                        <RecordPreviewButton kind="product" record={product}/>
                        {!readOnly ? (
                          <>
                            <button
                              type="button"
                              className={`${styles.actionButton} ${styles.editButton}`}
                              onClick={() => openEdit(product)}
                              aria-label={`Edit ${product.name}`}
                            >
                              <PencilIcon size={19} />
                            </button>
                            <button
                              type="button"
                              className={`${styles.actionButton} ${styles.actionDanger}`}
                              onClick={() => setDeleting(product)}
                              aria-label={`Delete ${product.name}`}
                            >
                              <TrashIcon size={19} />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className={styles.emptyCell}>
                  {initialError
                    ? "Products could not be loaded. See the message above."
                    : products.length === 0
                      ? readOnly
                        ? "No active products are currently available."
                        : "No products found. Click “Add Product” to create the first one."
                      : "No products match the current filter. Adjust the category or search term."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* --- Add / Edit product modal --- */}
      {!readOnly && modal && (
        <ProductFormModal
          key={modal.mode === "edit" ? modal.product.id : "add"}
          product={modal.mode === "edit" ? modal.product : null}
          categories={categories}
          references={references}
          onClose={closeModal}
          onSave={handleSave}
          submitting={submitting}
          onThumbnailUpload={handleThumbnailUpload}
          onGalleryUpload={handleGalleryUpload}
        />
      )}

      {/* --- Delete confirmation modal --- */}
      {!readOnly && deleting ? (
        <div className={styles.overlay}>
          <div
            className={`${styles.modal} ${styles.confirmModal}`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-product-title"
          >
            <div className={styles.modalHeader}>
              <h2 id="delete-product-title" className={styles.confirmTitle}>
                Delete product?
              </h2>
            </div>
            <p className={styles.confirmText}>
              “{deleting.name}” and its variants will be permanently removed.
              This cannot be undone.
            </p>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setDeleting(null)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.deleteButton}
                onClick={confirmDelete}
                disabled={submitting}
              >
                {submitting ? "Deleting…" : "Delete product"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
