"use client";
import {orderDay,orderDateLabel,orderSaleLabel,type OrderManagementTab} from "@/lib/order-management";
import RecordPreviewButton from "@/components/admin/RecordPreviewButton";
import GcashRefundManager from "@/components/admin/GcashRefundManager";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { GcashPaymentRow, OrderRow, OrderStatus } from "@/lib/data/types";
import {
  reviewGcashPaymentAction,
  confirmOrderPaymentAction,
  updateOrderStatusAction,
  updateFulfillmentStageAction,
} from "@/app/admin/(shell)/orders/actions";
import styles from "./OrdersManager.module.css";
import { MapPinIcon, SearchIcon, CloseIcon } from "./icons";
import OrderLocationMap from "./OrderLocationMap";
import { STORE_INFO } from "@/components/customer/data";

type DisplayOrder = {
  source: OrderRow;
  /** Database row id — used for persistence, never shown to the admin. */
  dbId: string;
  /** Human-friendly order identifier shown in the table (order number). */
  id: string;
  customer: string;
  email: string;
  item: string;
  quantity: number;
  total: number;
  paymentMethod: string;
  /** orders.payment_status — 'pending' | 'paid' | 'rejected' | ... */
  paymentStatus: string;
  /** The customer's actual GCash submission, when one exists. */
  gcashPayment: GcashPaymentRow | null;
  date: string;
  status: OrderStatus;
  fulfillmentStage: string;
  fulfillmentMethod: "delivery" | "pickup";
  /** Delivery address + coordinates snapshotted on the order. Null when the
   *  order was placed without a map location (e.g. walk-in / legacy orders). */
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  customerPhone: string | null;
};

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Pending",
  shipping: "Shipping",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** Badges shown in the GCash payment verification modal. */
const PAYMENT_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  pending: { label: "Pending Verification", className: styles.payPending },
  paid: { label: "Paid", className: styles.payPaid },
  rejected: { label: "Rejected", className: styles.payRejected },
};

/* Table column widths: keep the action controls on one line while giving
   the order details columns as much room as practical. */
const COLUMN_WIDTHS = [10, 15, 13, 8, 11, 11, 8, 9, 15];


function formatPeso(value: number): string {
  return `₱${value.toLocaleString("en-US")}`;
}

function formatLabelAmount(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

function formatLabelPaymentStatus(order: DisplayOrder): string {
  if (order.paymentStatus === "paid") return "PAID — NO COLLECTION";
  if (order.paymentStatus === "refunded") return "REFUNDED";
  if (order.fulfillmentMethod === "pickup" && (order.paymentMethod === "Cash on Delivery" || order.paymentMethod === "Cash")) return "DUE AT PICKUP";
  if (order.paymentMethod === "Cash on Delivery" || order.paymentMethod === "Cash") return "TO COLLECT";
  if (order.paymentStatus === "pending") return "AWAITING VERIFICATION";
  if (order.paymentStatus === "rejected") return "PAYMENT REJECTED";
  return "NOT PAID";
}

function getShippingLabelItems(order: DisplayOrder): string[] {
  return (order.source.order_items ?? []).map(
    (item) => `${item.product_name} × ${item.quantity}`
  );
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Normalizes the embedded gcash_payments resource (object or array). */
function toGcashPayment(order: OrderRow): GcashPaymentRow | null {
  const raw = order.gcash_payments;
  if (Array.isArray(raw)) return raw[0] ?? null;
  return (raw as GcashPaymentRow | null) ?? null;
}

function toDisplayOrder(order: OrderRow): DisplayOrder {
  const items = order.order_items ?? [];
  const first = items[0];
  const item =
    items.length > 1
      ? `${first?.product_name ?? "Multiple items"} +${items.length - 1}`
      : first?.product_name ?? "—";
  const quantity = items.reduce((sum, line) => sum + line.quantity, 0);

  const gcashPayment = toGcashPayment(order);
  const displayPaymentStatus = order.payment_status === "paid" || order.payment_status === "refunded"
    ? order.payment_status
    : gcashPayment?.status === "paid" ? "paid" : order.payment_status;
  return {
    source: order,
    dbId: order.id,
    id: order.order_number,
    customer: order.customer_name,
    email: order.customer_email ?? "—",
    item,
    quantity,
    total: order.total,
    paymentMethod:
      order.payment_method === "gcash" ? "GCash" : order.payment_method === "cash" ? "Cash" : "Cash on Delivery",
    paymentStatus: displayPaymentStatus,
    gcashPayment,
    date: formatDate(order.created_at),
    status: order.status,
    fulfillmentStage: order.fulfillment_stage ?? (order.status === "shipping" ? (order.custom_build_id ? "parts_preparation" : "to_pack") : order.status === "completed" ? (order.fulfillment_method === "pickup" ? "picked_up" : "delivered") : order.status),
    fulfillmentMethod: order.fulfillment_method ?? "delivery",
    address: order.shipping_address,
    latitude: order.shipping_latitude ?? null,
    longitude: order.shipping_longitude ?? null,
    customerPhone: order.customer_phone,
  };
}

type OrdersManagerProps = {
  initialOrders: OrderRow[];
  error?: string | null;
  activeTab?: Exclude<OrderManagementTab,"returns"|"refunds">;
  canManageRefunds?: boolean;
};

export default function OrdersManager({
  initialOrders,
  error: initialError,
  activeTab="all",
  canManageRefunds=false,
}: OrdersManagerProps) {
  const router = useRouter();
  const [orders, setOrders] = useState<DisplayOrder[]>(
    () => initialOrders.map(toDisplayOrder),
  );
  const [query, setQuery] = useState("");
  useEffect(()=>{setOrders(initialOrders.map(toDisplayOrder));},[initialOrders]);
  const [verifying, setVerifying] = useState<DisplayOrder | null>(null);
  const [viewingLocation, setViewingLocation] = useState<DisplayOrder | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [enlarged, setEnlarged] = useState(false);
  const [completingOrder, setCompletingOrder] = useState<DisplayOrder | null>(null);
  const [deliveryNote, setDeliveryNote] = useState("");
  const [deliveryPhotos, setDeliveryPhotos] = useState<File[]>([]);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [confirmingStage, setConfirmingStage] = useState<DisplayOrder | null>(null);
  const [savingStage, setSavingStage] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState<DisplayOrder | null>(null);
  const [savingPayment, setSavingPayment] = useState(false);
  const [shippingLabelPrintOpened, setShippingLabelPrintOpened] = useState(false);

  const visibleOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((order) => {
      // GCash refund requests belong exclusively in the combined Returns /
      // Refunds queue, not in the ordinary order status tables.
      if (order.source.gcash_refund_pending) return false;
      const matchesTab = activeTab === "all" ||
        (activeTab === "cancelled"
          ? order.status === "cancelled" && !order.source.gcash_refund_pending
          : order.status === activeTab);
      if (!matchesTab) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.customer.toLowerCase().includes(q) ||
        order.email.toLowerCase().includes(q)
      );
    });
  }, [orders, query, activeTab]);

  const orderDateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of visibleOrders) {
      const day = orderDay(order.source.created_at);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return counts;
  }, [visibleOrders]);

  const error = actionError ?? initialError ?? null;

  const updateStatus = async (id: string, status: OrderStatus) => {
    const order = orders.find((candidate) => candidate.dbId === id);
    if (!order) return;
    const result = await updateOrderStatusAction(order.dbId, status);
    if (result.error) {
      setActionError(result.error);
      return;
    }
    setActionError(null);
    setOrders((current) =>
      current.map((candidate) =>
        candidate.dbId === order.dbId ? { ...candidate, status, fulfillmentStage: status === "shipping" ? (candidate.source.custom_build_id ? "parts_preparation" : "to_pack") : status === "completed" ? "delivered" : status === "cancelled" ? "cancelled" : candidate.fulfillmentStage } : candidate,
      ),
    );
  };

  const advanceFulfillment = async (order: DisplayOrder): Promise<boolean> => {
    const custom = Boolean(order.source.custom_build_id);
    const next: Record<string, string> = order.fulfillmentMethod === "pickup"
      ? custom
        ? { parts_preparation: "assembly", assembly: "quality_check", quality_check: "ready_for_pickup", ready_for_pickup: "picked_up" }
        : { to_pack: "packing", packing: "ready_for_pickup", ready_for_pickup: "picked_up" }
      : custom
        ? { parts_preparation: "assembly", assembly: "quality_check", quality_check: "ready_for_dispatch", ready_for_dispatch: "out_for_delivery" }
        : { to_pack: "packing", packing: "ready_for_dispatch", ready_for_dispatch: "out_for_delivery" };
    const stage = next[order.fulfillmentStage];
    if (!stage) return false;
    const result = await updateFulfillmentStageAction(order.dbId, stage);
    if (result.error) { setActionError(result.error); return false; }
    setActionError(null);
    setOrders((current) => current.map((candidate) =>
      candidate.dbId === order.dbId ? { ...candidate, fulfillmentStage: stage, status: stage === "picked_up" ? "completed" : candidate.status } : candidate
    ));
    return true;
  };

  const confirmFulfillmentStage = async () => {
    if (!confirmingStage || savingStage) return;
    setSavingStage(true);
    const updated = await advanceFulfillment(confirmingStage);
    if (updated) { setConfirmingStage(null); setShippingLabelPrintOpened(false); }
    setSavingStage(false);
  };

  const fulfillmentConfirmation = (order: DisplayOrder) => {
    const messages: Record<string, { title: string; message: string }> = {
      to_pack: { title: "Confirm packing", message: "Do you confirm that this order is now being packed?" },
      packing: order.fulfillmentMethod === "pickup"
        ? { title: "Confirm ready for pickup", message: "Do you confirm that this order has been fully packed and is ready for the customer to collect at LNR Cycle Center?" }
        : { title: "Confirm ready for dispatch", message: "Do you confirm that this order has been fully packed and is ready for dispatch?" },
      parts_preparation: { title: "Confirm parts preparation", message: "Do you confirm that all required parts are ready and the bike can move to assembly?" },
      assembly: { title: "Confirm assembly complete", message: "Do you confirm that the bike assembly is complete and ready for quality inspection?" },
      quality_check: { title: "Confirm quality check", message: order.fulfillmentMethod === "pickup" ? "Do you confirm that the bike passed quality inspection and is ready for customer pickup?" : "Do you confirm that the bike passed quality inspection and is ready for dispatch?" },
      ready_for_dispatch: { title: "Confirm out for delivery", message: "Do you confirm that this order has been handed over for delivery and is now out for delivery?" },
      ready_for_pickup: { title: "Confirm customer pickup", message: "Do you confirm that the customer has collected this order from LNR Cycle Center?" },
    };
    return messages[order.fulfillmentStage] ?? { title: "Confirm status update", message: `Do you want to update this order to ${fulfillmentButtonLabel(order)}?` };
  };

  const fulfillmentButtonLabel = (order: DisplayOrder) => {
    const labels: Record<string, string> = {
      to_pack: "Start packing", packing: order.fulfillmentMethod === "pickup" ? "Mark ready for pickup" : "Mark ready for dispatch",
      parts_preparation: "Start assembly", assembly: "Start quality check",
      quality_check: order.fulfillmentMethod === "pickup" ? "Mark ready for pickup" : "Mark ready for dispatch",
      ready_for_pickup: "Mark as picked up",
      ready_for_dispatch: "Out for delivery",
    };
    return labels[order.fulfillmentStage] ?? "Update stage";
  };

  // Print a parcel label when delivery orders enter packing, or a pickup slip
  // immediately before a store-pickup order is marked ready for collection.
  // Custom builds reach that release point after quality check.
  const shouldShowFulfillmentPrintout = (order: DisplayOrder) =>
    order.fulfillmentMethod === "pickup"
      ? order.fulfillmentStage === "packing" ||
        (Boolean(order.source.custom_build_id) && order.fulfillmentStage === "quality_check")
      : order.fulfillmentStage === "to_pack" ||
        (Boolean(order.source.custom_build_id) && order.fulfillmentStage === "quality_check");

  const openReview = (order: DisplayOrder) => {
    setRejecting(false);
    setRejectReason("");
    setActionError(null);
    setVerifying(order);
  };

  const closeVerification = () => {
    setVerifying(null);
    setReviewing(false);
    setRejecting(false);
    setRejectReason("");
    setEnlarged(false);
  };

  const openLocation = (order: DisplayOrder) => {
    setActionError(null);
    setViewingLocation(order);
  };

  const closeLocation = () => {
    setViewingLocation(null);
  };

  const openDeliveryConfirmation = (order: DisplayOrder) => {
    setActionError(null); setDeliveryNote(""); setDeliveryPhotos([]); setCompletingOrder(order);
  };
  const addDeliveryPhotos = (files: FileList | null) => {
    const selected = Array.from(files ?? []);
    if (!selected.length) return;

    const invalid = selected.filter((file) =>
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size === 0 || file.size > 10 * 1024 * 1024
    );
    const valid = selected.filter((file) =>
      ["image/png", "image/jpeg", "image/webp"].includes(file.type) && file.size > 0 && file.size <= 10 * 1024 * 1024
    );
    const existingKeys = new Set(deliveryPhotos.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
    const additions = valid.filter((file) => {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingKeys.has(key)) return false;
      existingKeys.add(key);
      return true;
    });
    const slots = Math.max(0, 5 - deliveryPhotos.length);
    const accepted = additions.slice(0, slots);
    if (accepted.length) setDeliveryPhotos((current) => [...current, ...accepted]);

    if (invalid.length) {
      setActionError("Only PNG, JPG or WebP photos up to 10 MB each are supported. Valid photos were kept.");
    } else if (additions.length > slots) {
      setActionError("You can attach up to five photos in total. Remove a selected photo to add another.");
    } else {
      setActionError(null);
    }
  };

  const removeDeliveryPhoto = (index: number) => {
    setDeliveryPhotos((current) => current.filter((_, photoIndex) => photoIndex !== index));
    setActionError(null);
  };

  const confirmDelivery = async () => {
    if (!completingOrder || savingDelivery) return;
    if (deliveryPhotos.length === 0) { setActionError("Upload at least one proof of delivery photo before completing this order."); return; }
    setSavingDelivery(true); setActionError(null);
    try {
      const form = new FormData(); form.set("note", deliveryNote);
      for (const photo of deliveryPhotos) form.append("photos", photo);
      const response = await fetch(`/api/admin/orders/${completingOrder.dbId}/delivery-proof`, { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Delivery confirmation could not be saved.");
      setOrders((current) => current.map((candidate) => candidate.dbId === completingOrder.dbId ? { ...candidate, status: "completed", fulfillmentStage: "delivered" } : candidate));
      setCompletingOrder(null); setDeliveryNote(""); setDeliveryPhotos([]);
    } catch (error) { setActionError(error instanceof Error ? error.message : "Delivery confirmation could not be saved."); }
    finally { setSavingDelivery(false); }
  };

  const handleConfirmPayment = async () => {
    if (!confirmingPayment || savingPayment) return;
    setSavingPayment(true);
    setActionError(null);
    const result = await confirmOrderPaymentAction(confirmingPayment.dbId);
    if (result.error) {
      setActionError(result.error);
      setSavingPayment(false);
      return;
    }
    setOrders((current) => current.map((order) => order.dbId === confirmingPayment.dbId
      ? { ...order, paymentStatus: "paid", source: { ...order.source, payment_status: "paid" } }
      : order));
    setConfirmingPayment(null);
    setSavingPayment(false);
    router.refresh();
  };

  const handleApprove = (order: DisplayOrder) => {
    if (order.paymentMethod === "GCash") {
      openReview(order);
    } else {
      void updateStatus(order.dbId, "shipping");
    }
  };

  const handleReview = async (decision: "paid" | "rejected") => {
    if (!verifying) return;
    setReviewing(true);
    setActionError(null);

    const result = await reviewGcashPaymentAction(
      verifying.dbId,
      decision,
      decision === "rejected" ? rejectReason || null : null
    );
    if (result.error) {
      setActionError(result.error);
      setReviewing(false);
      return;
    }

    const reviewedId = verifying.dbId;
    setOrders((current) =>
      current.map((order) => {
        if (order.dbId !== reviewedId) return order;
        return {
          ...order,
          // A cancelled order stays cancelled after payment verification;
          // approval only makes it eligible for the refund settlement queue.
          status: decision === "paid" && order.status === "pending" && !order.source.gcash_refund_pending ? "shipping" : order.status,
          fulfillmentStage: decision === "paid" && order.status === "pending" && !order.source.gcash_refund_pending ? (order.source.custom_build_id ? "parts_preparation" : "to_pack") : order.fulfillmentStage,
          paymentStatus: decision,
          source: { ...order.source, payment_status: decision, gcash_refund_pending: decision === "rejected" ? false : order.source.gcash_refund_pending },
          gcashPayment: order.gcashPayment
            ? {
                ...order.gcashPayment,
                status: decision,
                rejection_reason:
                  decision === "rejected" ? rejectReason || null : null,
                reviewed_at: new Date().toISOString(),
              }
            : order.gcashPayment,
        };
      })
    );

    // Refresh server-rendered refund queues and server data after the review.
    router.refresh();
    setReviewing(false);
    setRejecting(false);
    setRejectReason("");
    setEnlarged(false);
    setVerifying(null);
  };

  return (
    <div className={styles.card}>
      {error ? (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      ) : null}

      {/* --- Search bar --- */}
      <div className={styles.search}>
        <SearchIcon size={16} className={styles.searchIcon} />
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search by Order ID, Customer Name, or Email..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search orders"
        />
      </div>

      {/* --- Orders table --- */}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <colgroup>
            {COLUMN_WIDTHS.map((width, index) => (
              <col key={`order-column-${index}`} style={{ width: `${width}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Customer</th>
              <th>Items</th>
              <th>Total</th>
              <th>Payment Method</th>
              <th>Fulfillment</th>
              <th>Sales channel</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleOrders.length > 0 ? (
              visibleOrders.map((order,index) => (
                <Fragment key={order.dbId}>
                {index===0||orderDay(order.source.created_at)!==orderDay(visibleOrders[index-1].source.created_at)?<tr className={styles.dateSection}><th colSpan={9} scope="rowgroup"><div className={styles.dateSectionContent}><span>{orderDateLabel(order.source.created_at)}</span><span className={styles.dateSectionCount}>{orderDateCounts.get(orderDay(order.source.created_at)) ?? 1} {(orderDateCounts.get(orderDay(order.source.created_at)) ?? 1) === 1 ? "order" : "orders"}</span></div></th></tr>:null}
                <tr>
                  <td className={styles.cellId}>{order.id}</td>
                  <td>
                    <p className={styles.customerName}>{order.customer}</p>
                    <p className={styles.customerEmail}>{order.email}</p>
                  </td>
                  <td>
                    <div className={styles.itemsCell}>
                      <span className={styles.itemName}>{order.item}</span>
                      <span className={styles.itemQty}>x{order.quantity}</span>
                    </div>
                  </td>
                  <td className={styles.cellTotal}>{formatPeso(order.total)}</td>
                  <td>{order.paymentMethod}</td>
                  <td>{order.fulfillmentMethod === "pickup" ? "Store Pickup" : "Delivery"}</td>
                  <td><span className={styles.channelBadge} data-channel={order.source.sale_channel??"online"}>{orderSaleLabel(order.source)}</span></td>
                  <td>
                    <span
                      className={`${styles.badge} ${styles[`badge${STATUS_LABELS[order.status]}`]}`}
                    >
                      {order.status === "shipping" && order.fulfillmentMethod === "pickup" ? "Processing" : STATUS_LABELS[order.status]}
                    </span>
                  </td>
                  <td>
                    <div className={styles.actionsCell}>
                      <div className={styles.actionUtilityRow}>
                        <RecordPreviewButton kind="order" record={{...order.source, status: order.status, payment_status: order.paymentStatus as OrderRow["payment_status"], gcash_payments: order.gcashPayment}}/>
                        {order.fulfillmentMethod === "delivery" ? (
                          <button
                            type="button"
                            className={styles.mapButton}
                            onClick={() => openLocation(order)}
                            aria-label={`View delivery location for order ${order.id}`}
                            title="View delivery location"
                          >
                            <MapPinIcon size={14} />
                          </button>
                        ) : null}
                        {order.paymentMethod === "GCash" && (
                          <button
                            type="button"
                            className={styles.viewButton}
                            onClick={() => openReview(order)}
                          >
                            View Payment
                          </button>
                        )}
                        {canManageRefunds && (order.source.gcash_refund_pending || (order.status === "cancelled" && order.paymentMethod === "GCash" && Number(order.total) > 0 && ["paid", "refunded"].includes(order.paymentStatus))) ? (
                          <GcashRefundManager type="order" resourceId={order.dbId} reference={order.id}/>
                        ) : null}
                      </div>
                      {order.status === "pending" && !order.source.gcash_refund_pending && (
                        <div className={styles.actionStatusRow}>
                          {order.paymentMethod !== "GCash" && (
                            <button
                              type="button"
                              className={styles.approveButton}
                              onClick={() => handleApprove(order)}
                            >
                              Approve
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.cancelButton}
                            onClick={() => void updateStatus(order.dbId, "cancelled")}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                      {order.status === "completed" && order.paymentMethod !== "GCash" && order.paymentStatus !== "paid" && order.paymentStatus !== "refunded" ? (
                        <div className={styles.actionStatusRow}>
                          <button type="button" className={styles.approveButton} onClick={() => setConfirmingPayment(order)}>
                            Confirm Payment
                          </button>
                        </div>
                      ) : null}
                      {order.status === "shipping" && (
                        <div className={styles.actionStatusRow}>
                          {order.fulfillmentMethod === "delivery" && order.fulfillmentStage === "out_for_delivery" ? <button type="button" className={styles.completeButton} onClick={() => openDeliveryConfirmation(order)}>Complete</button> : <button type="button" className={styles.stageButton} onClick={() => { setActionError(null); setShippingLabelPrintOpened(false); setConfirmingStage(order); }}>{fulfillmentButtonLabel(order)}</button>}
                          <button
                            type="button"
                            className={styles.cancelButton}
                            onClick={() => void updateStatus(order.dbId, "cancelled")}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr></Fragment>
              ))
            ) : (
              <tr>
                <td colSpan={9} className={styles.emptyCell}>
                  No orders found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {confirmingPayment ? (
        <div className={styles.overlay} onMouseDown={(event) => { if (event.target === event.currentTarget && !savingPayment) setConfirmingPayment(null); }}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="payment-confirm-title">
            <div className={styles.modalHeader}>
              <h2 id="payment-confirm-title" className={styles.modalTitle}>Confirm payment received</h2>
              <button type="button" className={styles.closeButton} onClick={() => setConfirmingPayment(null)} disabled={savingPayment} aria-label="Close">×</button>
            </div>
            <p className={styles.deliveryIntro}>Order {confirmingPayment.id} · {confirmingPayment.customer}</p>
            <div className={styles.modalInfo}>
              <div className={styles.infoItem}><span className={styles.infoLabel}>Payment method</span><span className={styles.infoValue}>{confirmingPayment.paymentMethod}</span></div>
              <div className={styles.infoItem}><span className={styles.infoLabel}>Order total</span><span className={styles.infoValue}>{formatLabelAmount(confirmingPayment.total)}</span></div>
            </div>
            <p className={styles.stageConfirmMessage}>Confirm that the customer has actually paid and the cash has been collected. This records the payment and adds it to revenue as of now.</p>
            <div className={styles.modalActions}>
              <button type="button" className={styles.modalCancelButton} onClick={() => setConfirmingPayment(null)} disabled={savingPayment}>Back</button>
              <button type="button" className={styles.approvePaymentButton} onClick={() => void handleConfirmPayment()} disabled={savingPayment}>{savingPayment ? "Saving…" : "Confirm Payment"}</button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmingStage ? (
        <div className={styles.overlay} onMouseDown={(event) => { if (event.target === event.currentTarget && !savingStage) { setConfirmingStage(null); setShippingLabelPrintOpened(false); } }}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="fulfillment-confirm-title">
            <div className={styles.modalHeader}>
              <h2 id="fulfillment-confirm-title" className={styles.modalTitle}>{fulfillmentConfirmation(confirmingStage).title}</h2>
              <button type="button" className={styles.closeButton} onClick={() => { setConfirmingStage(null); setShippingLabelPrintOpened(false); }} disabled={savingStage} aria-label="Close">×</button>
            </div>
            <p className={styles.deliveryIntro}>Order {confirmingStage.id} · {confirmingStage.customer}</p>
            <p className={styles.stageConfirmMessage}>{fulfillmentConfirmation(confirmingStage).message}</p>
            {shouldShowFulfillmentPrintout(confirmingStage) ? (
              <>
                <p className={styles.stageConfirmHint}>
                  {confirmingStage.fulfillmentMethod === "pickup"
                    ? "A compact pickup slip and receipt are ready below."
                    : "A compact waybill and itemized receipt are ready below."}
                </p>
                <div className={styles.shippingLabelPrintArea}>
                  <article className={styles.shippingLabel}>
                    <header className={styles.shippingLabelBrand}>
                      <img src="/assets/brand/logo-lnr.png" alt="LNR Cycle Center" className={styles.shippingLabelLogo} />
                      <span>{confirmingStage.fulfillmentMethod === "pickup" ? "PICKUP SLIP + RECEIPT" : "WAYBILL + RECEIPT"}</span>
                    </header>

                    <div className={styles.shippingLabelOrder}>
                      <div>
                        <span>ORDER NO.</span>
                        <strong>{confirmingStage.id}</strong>
                      </div>
                      <time>{confirmingStage.date}</time>
                    </div>

                    <section className={styles.shippingLabelSection}>
                      <h3>{confirmingStage.fulfillmentMethod === "pickup" ? "CUSTOMER / PICKUP" : "SHIP TO"}</h3>
                      <strong>{confirmingStage.source.customer_name || confirmingStage.customer || "Customer"}</strong>
                      <p><b>PHONE</b> {confirmingStage.source.customer_phone || "Not provided"}</p>
                      {confirmingStage.fulfillmentMethod === "pickup" ? (
                        <p>Collect from LNR Cycle Center.</p>
                      ) : (
                        <p>{confirmingStage.source.shipping_address || "Complete delivery address not provided"}</p>
                      )}
                    </section>

                    <section className={styles.shippingLabelSender}>
                      <span>FROM</span>
                      <strong>{STORE_INFO.name}</strong>
                      <p>{[STORE_INFO.addressLine1, STORE_INFO.addressLine2].filter(Boolean).join(" ")}</p>
                      <p>(052) 830 4409</p>
                    </section>

                    <section className={styles.shippingLabelItems}>
                      <div className={styles.shippingLabelItemsHeading}>
                        <h3>ITEMIZED RECEIPT</h3>
                        <span>{(confirmingStage.source.order_items ?? []).length} ITEM TYPES</span>
                      </div>
                      {(confirmingStage.source.order_items ?? []).length > 0 ? (
                        (confirmingStage.source.order_items ?? []).map((item, index) => (
                          <div className={styles.shippingLabelItemRow} key={item.id || `label-item-${index}`}>
                            <span>
                              <strong>{item.product_name}</strong>
                              <small>{item.quantity} × {formatLabelAmount(item.unit_price)}</small>
                            </span>
                            <b>{formatLabelAmount(item.line_total)}</b>
                          </div>
                        ))
                      ) : (
                        <p className={styles.shippingLabelEmpty}>Order item details unavailable</p>
                      )}
                    </section>

                    <section className={styles.shippingLabelReceipt}>
                      <div className={styles.shippingLabelTotalRow}>
                        <span>Subtotal</span>
                        <strong>{formatLabelAmount(confirmingStage.source.subtotal)}</strong>
                      </div>
                      {confirmingStage.source.shipping_fee > 0 ? (
                        <div className={styles.shippingLabelTotalRow}>
                          <span>Shipping</span>
                          <strong>{formatLabelAmount(confirmingStage.source.shipping_fee)}</strong>
                        </div>
                      ) : null}
                      {confirmingStage.source.discount > 0 ? (
                        <div className={styles.shippingLabelTotalRow}>
                          <span>Discount</span>
                          <strong>−{formatLabelAmount(confirmingStage.source.discount)}</strong>
                        </div>
                      ) : null}
                      <div className={styles.shippingLabelGrandTotal}>
                        <span>ORDER TOTAL</span>
                        <strong>{formatLabelAmount(confirmingStage.total)}</strong>
                      </div>
                      <div className={styles.shippingLabelPayment}>
                        <div>
                          <span>{confirmingStage.paymentMethod.toUpperCase()}</span>
                          <strong>{formatLabelPaymentStatus(confirmingStage)}</strong>
                        </div>
                        <div>
                          <span>{confirmingStage.paymentStatus === "paid" ? "AMOUNT PAID" : confirmingStage.paymentStatus === "refunded" ? "AMOUNT REFUNDED" : confirmingStage.paymentMethod === "Cash on Delivery" || confirmingStage.paymentMethod === "Cash" ? "AMOUNT TO COLLECT" : confirmingStage.paymentStatus === "rejected" ? "AMOUNT DUE" : "PAYMENT TO VERIFY"}</span>
                          <strong>{formatLabelAmount(confirmingStage.total)}</strong>
                        </div>
                      </div>
                    </section>

                    <footer className={styles.shippingLabelFooter}>
                      <span>LNR CYCLE CENTER · THANK YOU</span>
                      <span>{confirmingStage.fulfillmentMethod === "pickup" ? "PRESENT AT PICKUP" : "HANDLE WITH CARE"}</span>
                    </footer>
                  </article>
                </div>
              </>
            ) : (
              <p className={styles.stageConfirmHint}>The customer’s order tracking will be updated after you confirm.</p>
            )}

            {actionError ? <div className={styles.errorBanner} role="alert">{actionError}</div> : null}
            {shouldShowFulfillmentPrintout(confirmingStage) ? (
              <div className={styles.labelPrintActionRow}>
                <button
                  type="button"
                  className={styles.labelPrintButton}
                  onClick={() => { window.print(); setShippingLabelPrintOpened(true); }}
                  disabled={savingStage}
                >
                  {shippingLabelPrintOpened
                    ? (confirmingStage.fulfillmentMethod === "pickup" ? "Print pickup slip again" : "Print shipping label again")
                    : (confirmingStage.fulfillmentMethod === "pickup" ? "Print store pickup slip" : "Print shipping label")}
                </button>
              </div>
            ) : null}
            <div className={styles.modalActions}>
              <button type="button" className={styles.modalCancelButton} onClick={() => { setConfirmingStage(null); setShippingLabelPrintOpened(false); }} disabled={savingStage}>Cancel</button>
              <button
                type="button"
                className={styles.confirmButton}
                onClick={() => void confirmFulfillmentStage()}
                disabled={savingStage}
              >
                {savingStage ? "Updating…" : shouldShowFulfillmentPrintout(confirmingStage) && !shippingLabelPrintOpened ? "Continue without printing" : "Confirm Update"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {completingOrder ? (
        <div className={styles.overlay} onMouseDown={(event) => { if (event.target === event.currentTarget && !savingDelivery) setCompletingOrder(null); }}>
          <div className={`${styles.modal} ${styles.deliveryModal}`} role="dialog" aria-modal="true" aria-labelledby="delivery-proof-title">
            <div className={styles.deliveryModalHeader}>
              <div>
                <span className={styles.deliveryEyebrow}>FINAL FULFILLMENT STEP</span>
                <h2 id="delivery-proof-title" className={styles.deliveryTitle}>Confirm delivery</h2>
                <p className={styles.deliverySubtitle}>Add proof that the order has safely reached the customer.</p>
              </div>
              <button type="button" className={styles.closeButton} onClick={() => setCompletingOrder(null)} disabled={savingDelivery} aria-label="Close">×</button>
            </div>

            <div className={styles.deliveryOrderSummary}>
              <div><span>ORDER NUMBER</span><strong>{completingOrder.id}</strong></div>
              <div><span>CUSTOMER</span><strong>{completingOrder.customer}</strong></div>
              <div><span>ORDER TOTAL</span><strong>{formatLabelAmount(completingOrder.total)}</strong></div>
            </div>

            <div className={styles.deliveryField}>
              <label className={styles.deliveryLabel} htmlFor="delivery-note">Delivery note <span>Optional</span></label>
              <textarea
                id="delivery-note"
                className={styles.deliveryTextarea}
                rows={3}
                maxLength={1000}
                placeholder="Add a short note, such as who received the order or where it was left."
                value={deliveryNote}
                onChange={(event) => setDeliveryNote(event.target.value)}
                disabled={savingDelivery}
              />
              <span className={styles.deliveryCharacterCount}>{deliveryNote.length}/1,000 characters</span>
            </div>

            <div className={styles.deliveryField}>
              <div className={styles.deliveryUploadHeading}>
                <label className={styles.deliveryLabel} htmlFor="delivery-photos">Proof of delivery photos <span>Required</span></label>
                <span className={styles.deliveryPhotoCount}>{deliveryPhotos.length}/5 selected</span>
              </div>
              <input
                id="delivery-photos"
                className={styles.deliveryFileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                disabled={savingDelivery || deliveryPhotos.length >= 5}
                onChange={(event) => {
                  addDeliveryPhotos(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
              <label className={styles.deliveryUploadZone} htmlFor="delivery-photos">
                <span className={styles.deliveryUploadIcon} aria-hidden="true">＋</span>
                <span className={styles.deliveryUploadCopy}>
                  <strong>{deliveryPhotos.length ? "Add more delivery photos" : "Choose delivery photos"}</strong>
                  <small>Select multiple images at once or add them in separate selections.</small>
                </span>
                <span className={styles.deliveryUploadLimit}>UP TO 5</span>
              </label>
              <p className={styles.deliveryHint}>PNG, JPG or WebP · up to 10 MB per photo. At least one photo is required.</p>

              {deliveryPhotos.length ? (
                <ul className={styles.deliveryPhotoList} aria-label="Selected proof of delivery photos">
                  {deliveryPhotos.map((photo, index) => (
                    <li className={styles.deliveryPhotoItem} key={`${photo.name}-${photo.lastModified}-${index}`}>
                      <span className={styles.deliveryPhotoIndex}>{index + 1}</span>
                      <span className={styles.deliveryPhotoDetails}>
                        <strong>{photo.name}</strong>
                        <small>{(photo.size / (1024 * 1024)).toFixed(2)} MB</small>
                      </span>
                      <button type="button" className={styles.removeDeliveryPhoto} onClick={() => removeDeliveryPhoto(index)} disabled={savingDelivery} aria-label={`Remove ${photo.name}`}>×</button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {actionError ? <div className={styles.errorBanner} role="alert">{actionError}</div> : null}
            <div className={styles.deliveryModalActions}>
              <button type="button" className={styles.modalCancelButton} onClick={() => setCompletingOrder(null)} disabled={savingDelivery}>Back</button>
              <button type="button" className={styles.confirmButton} onClick={() => void confirmDelivery()} disabled={savingDelivery || deliveryPhotos.length === 0}>
                {savingDelivery ? "Saving delivery…" : `Confirm delivery · ${deliveryPhotos.length}/5 photos`}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* --- GCash payment verification modal --- */}
      {verifying ? (
        <div
          className={styles.overlay}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeVerification();
          }}
        >
          <div
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-title"
          >
            <div className={styles.modalHeader}>
              <h2 id="verify-title" className={styles.modalTitle}>
                {verifying.source.sale_channel==='in_store'?'Recorded GCash payment':'Review GCash Payment'}
              </h2>
              <button
                type="button"
                className={styles.closeButton}
                onClick={closeVerification}
                aria-label="Close"
              >
                <CloseIcon size={18} />
              </button>
            </div>

            {actionError ? (
              <div className={styles.errorBanner} role="alert">
                {actionError}
              </div>
            ) : null}

            <div className={styles.modalInfo}>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Order ID</span>
                <span className={styles.infoValue}>{verifying.id}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Customer</span>
                <span className={styles.infoValue}>{verifying.customer}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Payment Method</span>
                <span className={styles.infoValue}>GCash</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Payment Status</span>
                <span className={styles.infoValue}>
                  {verifying.gcashPayment ? (
                    <span
                      className={`${styles.payBadge} ${
                        PAYMENT_STATUS_LABELS[verifying.gcashPayment.status]
                          ?.className ?? ""
                      }`}
                    >
                      {PAYMENT_STATUS_LABELS[verifying.gcashPayment.status]
                        ?.label ?? verifying.gcashPayment.status}
                    </span>
                  ) : (
                    <span
                      className={`${styles.payBadge} ${
                        PAYMENT_STATUS_LABELS[verifying.paymentStatus]
                          ?.className ?? styles.payPending
                      }`}
                    >
                      {PAYMENT_STATUS_LABELS[verifying.paymentStatus]?.label ??
                        verifying.paymentStatus}
                    </span>
                  )}
                </span>
              </div>
            </div>

            {verifying.gcashPayment ? (
              <>
                <div className={styles.modalInfo}>
                  <div className={styles.infoItem}>
                    <span className={styles.infoLabel}>Sender Name</span>
                    <span className={styles.infoValue}>
                      {verifying.gcashPayment.sender_name}
                    </span>
                  </div>
                  <div className={styles.infoItem}>
                    <span className={styles.infoLabel}>Phone Number</span>
                    <span className={styles.infoValue}>
                      {verifying.gcashPayment.phone_number}
                    </span>
                  </div>
                  <div className={styles.infoItem}>
                    <span className={styles.infoLabel}>Reference Number</span>
                    <span className={styles.infoValue}>
                      {verifying.gcashPayment.reference_number ?? "—"}
                    </span>
                  </div>
                  <div className={styles.infoItem}>
                    <span className={styles.infoLabel}>Amount</span>
                    <span className={styles.infoValue}>
                      {formatPeso(verifying.total)}
                    </span>
                  </div>
                </div>

                {verifying.gcashPayment.status === "rejected" &&
                verifying.gcashPayment.rejection_reason ? (
                  <p className={styles.rejectionReason}>
                    Rejection reason: {verifying.gcashPayment.rejection_reason}
                  </p>
                ) : null}

                <div className={styles.receiptSection}>
                  <p className={styles.screenshotLabel}>Payment Screenshot</p>
                  <button
                    type="button"
                    className={styles.screenshotButton}
                    onClick={() => setEnlarged(true)}
                    aria-label="View payment screenshot larger"
                  >
                    <img
                      src={verifying.gcashPayment.screenshot_url}
                      alt="Customer submitted GCash payment screenshot"
                      className={styles.screenshotImage}
                    />
                  </button>
                  <p className={styles.screenshotHint}>
                    Click the screenshot to enlarge
                  </p>
                </div>

                {verifying.gcashPayment.status === "pending" ? (
                  <div className={styles.reviewBlock}>
                    {rejecting ? (
                      <div className={styles.rejectField}>
                        <label
                          className={styles.rejectLabel}
                          htmlFor="reject-reason"
                        >
                          Reason for rejection (optional)
                        </label>
                        <textarea
                          id="reject-reason"
                          className={styles.rejectInput}
                          rows={2}
                          value={rejectReason}
                          onChange={(event) => setRejectReason(event.target.value)}
                          placeholder="e.g. Screenshot does not match the order total"
                        />
                      </div>
                    ) : null}
                    <div className={styles.modalActions}>
                      {!rejecting ? (
                        <button
                          type="button"
                          className={styles.approvePaymentButton}
                          disabled={reviewing}
                          onClick={() => void handleReview("paid")}
                        >
                          {reviewing ? "Saving…" : "Approve Payment"}
                        </button>
                      ) : null}
                      {rejecting ? (
                        <button
                          type="button"
                          className={styles.modalCancelButton}
                          onClick={() => {
                            setRejecting(false);
                            setRejectReason("");
                          }}
                        >
                          Back
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.rejectPaymentButton}
                          onClick={() => setRejecting(true)}
                        >
                          Reject Payment
                        </button>
                      )}
                      {rejecting ? (
                        <button
                          type="button"
                          className={styles.rejectPaymentButton}
                          disabled={reviewing}
                          onClick={() => void handleReview("rejected")}
                        >
                          {reviewing ? "Saving…" : "Confirm Rejection"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : verifying.gcashPayment.status === "paid" ? (
                  <p className={styles.paidNote}>
                    {verifying.status === "cancelled"
                      ? "This payment is verified. The order remains cancelled and is now eligible for GCash refund settlement."
                      : "This payment has been approved and the order is now shipping."}
                  </p>
                ) : (
                  <p className={styles.rejectionReason}>
                    This GCash payment was rejected. It is not eligible for refund settlement.
                  </p>
                )}
              </>
            ) : (
              <p className={styles.noPayment}>
                {verifying.source.sale_channel==='in_store'&&verifying.paymentStatus==='paid'?`Payment was collected in-store. Reference: ${verifying.source.payment_reference||'Not provided'}. No online payment screenshot is required.`:'No payment has been submitted for this order yet.'}
              </p>
            )}

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.modalCancelButton}
                onClick={closeVerification}
              >
                {rejecting ? "Cancel" : "Close"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* --- Customer location modal --- */}
      {viewingLocation ? (
        <div
          className={styles.overlay}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeLocation();
          }}
        >
          <div
            className={`${styles.modal} ${styles.locationModal}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-title"
          >
            <div className={styles.modalHeader}>
              <h2 id="location-title" className={styles.modalTitle}>
                Customer Location
              </h2>
              <button
                type="button"
                className={styles.closeButton}
                onClick={closeLocation}
                aria-label="Close"
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <div className={styles.modalInfo}>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Order ID</span>
                <span className={styles.infoValue}>{viewingLocation.id}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Customer</span>
                <span className={styles.infoValue}>
                  {viewingLocation.customer}
                </span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Phone</span>
                <span className={styles.infoValue}>
                  {viewingLocation.customerPhone ?? "—"}
                </span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Payment Method</span>
                <span className={styles.infoValue}>
                  {viewingLocation.paymentMethod}
                </span>
              </div>
            </div>

            <div className={styles.locationAddress}>
              <span className={styles.infoLabel}>Delivery Address</span>
              <p className={styles.addressText}>
                {viewingLocation.address ??
                  "No address recorded for this order."}
              </p>
            </div>

            <OrderLocationMap
              key={viewingLocation.dbId}
              latitude={viewingLocation.latitude}
              longitude={viewingLocation.longitude}
              address={viewingLocation.address}
            />

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.modalCancelButton}
                onClick={closeLocation}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Enlarged screenshot lightbox */}
      {enlarged && verifying?.gcashPayment ? (
        <div
          className={styles.enlargeOverlay}
          onClick={() => setEnlarged(false)}
          role="presentation"
        >
          <button
            type="button"
            className={styles.enlargeClose}
            onClick={() => setEnlarged(false)}
            aria-label="Close enlarged screenshot"
          >
            <CloseIcon size={22} />
          </button>
          <img
            src={verifying.gcashPayment.screenshot_url}
            alt="Enlarged GCash payment screenshot"
            className={styles.enlargedImage}
          />
        </div>
      ) : null}
    </div>
  );
}
