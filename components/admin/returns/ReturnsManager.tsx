"use client";

import type { OrderRow } from "@/lib/data/types";
import type { OrderKind, OrderView } from "@/lib/order-management";
import { orderDateLabel, orderDay } from "@/lib/order-management";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { returnFetch } from "@/lib/returns/client";
import { RETURN_LABELS, formatReturnAmount, returnAmount, type ReturnRecord, type ReturnStatus } from "@/lib/returns/types";
import ReturnDetails from "@/components/customer/returns/ReturnDetails";
import GcashCancellationRefundQueue from "@/components/admin/orders/GcashCancellationRefundQueue";
import common from "@/components/customer/returns/Returns.module.css";
import styles from "./ReturnsManager.module.css";

type Page = { requests: ReturnRecord[]; page: number; total: number; hasMore: boolean };
type Category = "all" | "product" | "gcash";

function returnTime(value: string): string {
  return new Date(value).toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
  });
}

function dateGroupLabel(value: string): string {
  const day = orderDay(value);
  const today = orderDay(new Date().toISOString());
  const yesterday = orderDay(new Date(Date.now() - 86_400_000).toISOString());
  const label = orderDateLabel(value);
  return day === today ? `Today · ${label}` : day === yesterday ? `Yesterday · ${label}` : label;
}

function Review({
  request: initial,
  onClose,
  onChanged,
  canManageReturns,
}: {
  request: ReturnRecord;
  onClose: () => void;
  onChanged: () => Promise<void>;
  canManageReturns: boolean;
}) {
  const [request, setRequest] = useState(initial);
  const [decision, setDecision] = useState<"approved" | "rejected" | "received" | "refunded" | null>(null);
  const [note, setNote] = useState("");
  const [refundAmount, setRefundAmount] = useState(returnAmount(initial).toFixed(2));
  const [confirmed, setConfirmed] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function save() {
    if (!decision || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (decision === "refunded" && receiptFile) {
        const form = new FormData();
        form.append("file", receiptFile);
        const upload = await fetch("/api/admin/returns/" + encodeURIComponent(request.id) + "/refund-receipt", {
          method: "POST",
          body: form,
          credentials: "same-origin",
          cache: "no-store",
        });
        const uploadResult = await upload.json().catch(() => null);
        if (!upload.ok || !uploadResult) throw new Error(uploadResult?.error ?? "The refund receipt could not be uploaded.");
      }
      const changed = await returnFetch<ReturnRecord>("/api/admin/returns", {
        id: request.id,
        status: decision,
        note,
        refundedAmount: decision === "refunded" ? Number(refundAmount) : null,
      });
      setRequest((old) => ({ ...old, ...changed }));
      setDecision(null);
      setNote("");
      setConfirmed(false);
      setReceiptFile(null);
      await onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the decision.");
    } finally {
      setBusy(false);
    }
  }

  const choices: ("approved" | "rejected" | "received" | "refunded")[] = !canManageReturns
    ? []
    : request.status === "pending"
      ? ["approved", "rejected"]
      : request.status === "return_selected"
        ? ["received"]
        : request.status === "received"
          ? ["refunded"]
          : [];
  const label = {
    approved: "Approve request",
    rejected: "Reject request",
    received: request.return_scope === "build" ? "Mark whole build received" : "Mark item received",
    refunded: "Record completed refund",
  };

  return (
    <dialog
      ref={dialog}
      className={common.dialog}
      aria-labelledby="return-review-title"
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={onClose}
    >
      <header className={common.header}>
        <div>
          <p className={common.eyebrow}>{request.order?.order_number} · {request.order?.customer_name}</p>
          <h2 id="return-review-title">{request.return_scope === "build" ? "Custom bike build" : request.item?.product_name ?? "Return/refund request"}</h2>
        </div>
        <button type="button" className={common.close} disabled={busy} aria-label="Close return review" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <div className={common.body}>
        <p className={common.muted}>Quantity: {request.item?.quantity} · {[request.item?.size, request.item?.color].filter(Boolean).join(" · ")}</p>
        <p className={common.muted}>Customer contact: {request.order?.customer_phone || "Not provided"}<br />Original delivery: {request.order?.shipping_address || "Not provided"}</p>
        <p className={common.muted}>The displayed amount is an estimate after the order discount and excludes delivery. Confirm any applicable adjustments before arranging the refund.</p>
        {!canManageReturns ? <p className={common.notice}>Read-only access. An administrator must approve, reject, receive, or record the refund for this request.</p> : null}
        <ReturnDetails request={request} admin />
        {choices.length && !decision ? (
          <div className={styles.actions}>
            {choices.map((status) => (
              <button key={status} type="button" className={status === "rejected" ? styles.reject : common.primary} onClick={() => { setDecision(status); setError(null); }}>
                {label[status]}
              </button>
            ))}
          </div>
        ) : null}
        {decision ? (
          <form className={common.form} onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <h3>{label[decision]}</h3>
            <p className={common.muted}>
              {decision === "approved"
                ? "Approval lets the customer choose pickup or store drop-off. It does not send money or add stock."
                : decision === "received"
                  ? request.return_scope === "build"
                    ? "Confirm the complete custom bike and all listed components have arrived. Inspect the build before changing stock through Products. Receiving does not automatically restock components."
                    : "Confirm the physical item has arrived. Inspect it before changing stock through Products. Receiving does not automatically restock it."
                  : decision === "refunded"
                    ? "Record this only after the actual refund has been completed outside this website. This action does not transfer funds."
                    : "Explain the rejection. The customer will see this reason."}
            </p>
            <label>
              {decision === "refunded" ? "Actual refund reference and details" : decision === "rejected" ? "Reason for rejection" : "Note for the customer (optional)"}
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                minLength={["rejected", "refunded"].includes(decision) ? 10 : undefined}
                maxLength={2000}
                required={["rejected", "refunded"].includes(decision)}
                rows={3}
                disabled={busy}
              />
            </label>
            {decision === "refunded" ? (
              <label>
                Actual amount refunded (PHP)
                <input
                  type="number"
                  min="0.01"
                  max={returnAmount(request).toFixed(2)}
                  step="0.01"
                  value={refundAmount}
                  onChange={(event) => setRefundAmount(event.target.value)}
                  required
                  disabled={busy}
                />
                <small>Estimated maximum after order discount: {formatReturnAmount(request)}. Enter the amount actually transferred.</small>
              </label>
            ) : null}
            {decision === "refunded" ? (
              <>
                <label>
                  Refund receipt screenshot (optional)
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => setReceiptFile(event.target.files?.[0] ?? null)} />
                  <small>Attach a JPG, PNG or WebP screenshot, up to 10 MB. {receiptFile ? `Selected: ${receiptFile.name}` : "No screenshot selected."}</small>
                </label>
                <label className={styles.check}>
                  <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required disabled={busy} />
                  I confirm the shop has actually completed the refund.
                </label>
              </>
            ) : null}
            <div className={styles.actions}>
              <button type="button" className={common.secondary} onClick={() => { setDecision(null); setNote(""); }} disabled={busy}>Back</button>
              <button className={decision === "rejected" ? styles.reject : common.primary} disabled={busy || (decision === "refunded" && (!confirmed || !Number.isFinite(Number(refundAmount)) || Number(refundAmount) <= 0 || Number(refundAmount) > returnAmount(request)))}>{busy ? "Saving…" : "Confirm"}</button>
            </div>
          </form>
        ) : null}
        {request.status === "approved" ? <p className={common.notice}>Awaiting the customer’s return-method selection in My Orders.</p> : null}
        {error ? <p className={common.error} role="alert">{error}</p> : null}
      </div>
    </dialog>
  );
}

export default function ReturnsManager({
  kind,
  orders,
  canManageReturns = false,
}: {
  kind?: OrderKind | OrderView;
  orders: OrderRow[];
  canManageReturns?: boolean;
}) {
  const router = useRouter();
  const [category, setCategory] = useState<Category>("all");
  const [status, setStatus] = useState<"all" | ReturnStatus>("all");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page>({ requests: [], page: 0, total: 0, hasMore: false });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ReturnRecord | null>(null);
  const sequence = useRef(0);
  const gcashCount = orders.filter((order) => order.gcash_refund_pending === true).length;

  const requestCountsByDay = data.requests.reduce((counts, request) => {
    const day = orderDay(request.created_at);
    counts.set(day, (counts.get(day) ?? 0) + 1);
    return counts;
  }, new Map<string, number>());

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const result = await returnFetch<Page>(
        "/api/admin/returns?" + new URLSearchParams({ status, page: String(page), ...(kind ? { kind } : {}) }),
      );
      if (current === sequence.current) {
        setData(result);
        setError(null);
      }
    } catch (cause) {
      if (current === sequence.current) setError(cause instanceof Error ? cause.message : "Could not load requests.");
    } finally {
      if (current === sequence.current) setLoading(false);
    }
  }, [page, status, kind]);

  useEffect(() => {
    setLoading(true);
    void load();
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, 20000);
    return () => {
      sequence.current++;
      window.clearInterval(interval);
    };
  }, [load]);

  async function refreshAll() {
    setLoading(true);
    await load();
    router.refresh();
  }

  const categories: { id: Category; label: string; count?: number }[] = [
    { id: "all", label: "All" },
    { id: "product", label: "Product Returns", count: data.total },
    { id: "gcash", label: "GCash Cancellation Refunds", count: gcashCount },
  ];

  return (
    <section className={styles.card}>
      <header className={styles.workspaceHeader}>
        <div>
          <h2>Returns / Refunds</h2>
          <p>Review product return requests and GCash order-cancellation refunds in one workspace. Each case keeps its own review and settlement process.</p>
        </div>
        <button type="button" className={common.secondary} onClick={() => void refreshAll()}>Refresh</button>
      </header>

      <div className={styles.categoryTabs} role="group" aria-label="Refund case type">
        {categories.map((item) => (
          <button
            key={item.id}
            type="button"
            className={category === item.id ? styles.categoryTabActive : styles.categoryTab}
            aria-pressed={category === item.id}
            onClick={() => setCategory(item.id)}
          >
            {item.label}{item.count !== undefined ? <span>{item.count}</span> : null}
          </button>
        ))}
      </div>

      <div className={styles.queueOverview} aria-label="Returns and refunds overview">
        <div><span>Matching product returns</span><strong>{data.total.toLocaleString("en-PH")}</strong></div>
        <div><span>GCash cancellation refunds</span><strong>{gcashCount.toLocaleString("en-PH")}</strong></div>
        <div><span>Requests on this page</span><strong>{data.requests.length.toLocaleString("en-PH")}</strong></div>
      </div>

      {category !== "gcash" ? (
        <section className={styles.categorySection} aria-labelledby="product-returns-title">
          <div className={styles.sectionToolbar}>
            <div>
              <h3 id="product-returns-title">Product Returns</h3>
              <p>Requests for delivered products and custom bike builds.</p>
            </div>
            <div className={styles.controls}>
              <label>
                Status
                <select value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setPage(0); }}>
                  <option value="all">All statuses</option>
                  {Object.entries(RETURN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
          </div>

          {error ? <p className={common.error} role="alert">{error}</p> : null}
          {!loading && data.requests.length > 0 ? (
            <p className={styles.workflowHint}>The next step is shown on each request. Open a case to review its evidence and complete the available action.</p>
          ) : null}
          {loading ? (
            <p className={styles.empty} role="status">Loading product return requests…</p>
          ) : (
            <>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Order / customer</th><th>Return scope</th><th>Estimated amount</th><th>Submitted</th><th>Status</th><th>Return method</th><th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.requests.map((request, index) => (
                      <Fragment key={request.id}>
                        {index === 0 || orderDay(request.created_at) !== orderDay(data.requests[index - 1].created_at) ? (
                          <tr className={styles.dateSection}>
                            <th colSpan={7} scope="rowgroup">
                              <div className={styles.dateHeadingContent}>
                                <span>{dateGroupLabel(request.created_at)}</span>
                                <span className={styles.dateHeadingCount}>{requestCountsByDay.get(orderDay(request.created_at)) ?? 1} {(requestCountsByDay.get(orderDay(request.created_at)) ?? 1) === 1 ? "request" : "requests"}</span>
                              </div>
                            </th>
                          </tr>
                        ) : null}
                      <tr>
                        <td><strong>{request.order?.order_number}</strong><small>{request.order?.customer_name}</small></td>
                        <td>{request.return_scope === "build" ? "Whole custom bike build" : request.item?.product_name}<small>Quantity: {request.item?.quantity} · {request.evidence.length} evidence file(s)</small></td>
                        <td><strong>{formatReturnAmount(request)}</strong></td>
                        <td>{returnTime(request.created_at)}</td>
                        <td><span className={common.badge} data-status={request.status}>{RETURN_LABELS[request.status]}</span></td>
                        <td>{request.return_method === "rider_pickup" ? "Rider pickup" : request.return_method === "store_dropoff" ? "Store drop-off" : "Not selected"}</td>
                        <td>
                          <button type="button" className={common.secondary} onClick={() => setSelected(request)} aria-label={"Review return for " + request.order?.order_number}>
                            {!canManageReturns ? "View details" : request.status === "pending" ? "Review request" : request.status === "return_selected" ? "Confirm received" : request.status === "received" ? "Record refund" : "View details"}
                          </button>
                        </td>
                      </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              {!data.requests.length ? <p className={styles.empty}>No product return requests in this status.</p> : null}
              <div className={styles.pagination}>
                <span>{data.total} request(s) · Page {page + 1}</span>
                <button type="button" className={common.secondary} disabled={!page} onClick={() => setPage((value) => value - 1)}>Previous</button>
                <button type="button" className={common.secondary} disabled={!data.hasMore} onClick={() => setPage((value) => value + 1)}>Next</button>
              </div>
            </>
          )}
        </section>
      ) : null}

      {category !== "product" ? (
        <GcashCancellationRefundQueue orders={orders} canManageRefunds={canManageReturns} />
      ) : null}

      {selected ? <Review request={selected} onClose={() => setSelected(null)} onChanged={load} canManageReturns={canManageReturns} /> : null}
    </section>
  );
}
