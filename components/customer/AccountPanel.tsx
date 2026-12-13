"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getBrowserClient } from "@/lib/supabase/client";
import Link from "next/link";
import type { EventAnnouncementRow, EventRegistrationRow, OrderRow } from "@/lib/data/types";
import { cancelAccountItem } from "@/app/profile/account-actions";
import { accountPaymentLabel } from "@/lib/account-payment";
import EventTicketDialog from "./EventTicketDialog";
import BuildReviewForm from "./BuildReviewForm";
import { ProductReviewPanel } from "./ProductReviews";
import { ReturnItemDialog } from "./returns/ReturnOrderItem";
import { filterAccountOrders, ACCOUNT_ORDER_FILTERS, type AccountOrderFilter, getReturnableOrderItems, filterAccountEvents, ACCOUNT_EVENT_FILTERS, type AccountEventFilter, canCancelCustomerOrder, canCancelEventRegistration, canReviewOrderProducts, isReturnRequestBlockingRating, isOrderWithinReturnWindow, canViewEventAnnouncements } from "@/lib/account-orders";
import { returnFetch } from "@/lib/returns/client";
import { PRODUCT_PLACEHOLDER_SRC } from "./data";
import CustomerGcashRefundDetails from "./GcashRefundDetails";
import styles from "./AccountPanel.module.css";
const money=(v:number)=>new Intl.NumberFormat("en-PH",{style:"currency",currency:"PHP"}).format(v);
const date=(v:string)=>new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",dateStyle:"medium",timeStyle:"short"});
const ORDER_STAGE_LABELS:Record<string,string>={order_placed:"Order placed",to_pack:"Approved · To pack",packing:"Packing",ready_for_dispatch:"Ready for dispatch",out_for_delivery:"Out for delivery",parts_preparation:"Parts preparation",assembly:"Bike assembly",quality_check:"Quality check",ready_for_pickup:"Ready for pickup",picked_up:"Picked up",delivered:"Delivered",refund_pending:"Refund pending",cancelled:"Cancelled"};
function currentOrderStage(order:OrderRow):string{
  if(order.gcash_refund_pending)return "refund_pending";
  if(order.status==="completed")return order.fulfillment_method==="pickup"?"picked_up":"delivered";
  if(order.status==="cancelled")return "cancelled";
  return order.fulfillment_stage??"order_placed";
}
function orderStageStartedAt(order:OrderRow,stage:string):string|null{
  const entries=(order.fulfillment_history??[])
    .filter(entry=>entry.stage===stage)
    .sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
  const latest=entries[entries.length-1];
  if(latest?.created_at)return latest.created_at;
  return stage==="order_placed"?order.created_at:null;
}
function Modal({ title, children, onClose, busy=false }: { title: string; children: ReactNode; onClose:()=>void; busy?:boolean }) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous;};},[]);
  return <dialog ref={ref} className={styles.dialog} aria-label={title} onCancel={(event)=>{event.preventDefault();if(!busy)onClose();}} onClose={()=>{if(!ref.current?.open)onClose();}} onClick={(event)=>{if(!busy&&event.target===event.currentTarget)onClose();}}><div className={styles.dialogContent}><button type="button" className={styles.close} onClick={onClose} disabled={busy} aria-label="Close dialog">×</button>{children}</div></dialog>;
}
function OrderItemPreview({
  item,
  orderNumber,
  orderDate,
  orderId,
}: {
  item: NonNullable<OrderRow["order_items"]>[number];
  orderId: string;
  orderNumber?: string;
  orderDate?: string;
}) {
  const image=item.product?.product_images?.find(candidate=>candidate.is_primary)?.url??item.product?.product_images?.[0]?.url??PRODUCT_PLACEHOLDER_SRC;
  const options=[item.size,item.color].filter(value=>value&& !["One Size","Default","Standard"].includes(value)).join(" · ");
  return <div className={styles.orderItemPreview}>
    <img src={image} alt="" />
    <span className={styles.orderItemCopy}>
      <strong><Link className={styles.orderItemNameLink} href={`/profile/orders/${encodeURIComponent(orderId)}`} onClick={event=>event.stopPropagation()}>{item.product_name}</Link></strong>
      <span>Quantity: {item.quantity}</span>
      {options?<small className={styles.orderItemOptions}>{options}</small>:null}
      {orderNumber?<small className={styles.orderDateLine}>Order ID: {orderNumber}</small>:null}
      {orderDate?<small className={styles.orderDateLine}>Order Date: {orderDate}</small>:null}
    </span>
  </div>;
}
export default function AccountPanel({ kind, orders=[], registrations=[], eventAnnouncements=[], initialTicketCode }: { kind:"orders"|"events";orders?:OrderRow[];registrations?:EventRegistrationRow[];eventAnnouncements?:EventAnnouncementRow[]; initialTicketCode?:string }) {
  const router=useRouter();const [ticket,setTicket]=useState<EventRegistrationRow|null>(() => registrations.find((reg) => reg.registration_code === initialTicketCode) ?? null);const [cancel,setCancel]=useState<{id:string;name:string}|null>(null);const [pending,setPending]=useState(false);const [error,setError]=useState<string|null>(null);
  const [refundFollowUp,setRefundFollowUp]=useState<{type:"order"|"event";id:string;reference:string}|null>(null);
  const [filter,setFilter]=useState<AccountOrderFilter>("all");
  const [query,setQuery]=useState("");
  const [eventFilter,setEventFilter]=useState<AccountEventFilter>("all");
  const [returnOrderIds,setReturnOrderIds]=useState<string[]>([]);
  const [returnRatingBlockedOrderIds,setReturnRatingBlockedOrderIds]=useState<string[]>([]);
  const [returnRatingBlockedItemIds,setReturnRatingBlockedItemIds]=useState<string[]>([]);
  const [returnsLoading,setReturnsLoading]=useState(kind==="orders");
  const [returnsError,setReturnsError]=useState<string|null>(null);
  const [reloadReturns,setReloadReturns]=useState(0);
  const [cancelledIds,setCancelledIds]=useState<Set<string>>(()=>new Set());
  const [notice,setNotice]=useState("");
  const [returnOrder,setReturnOrder]=useState<OrderRow|null>(null);
  const [returnItem,setReturnItem]=useState<{order:OrderRow;item:NonNullable<OrderRow["order_items"]>[number]}|null>(null);
  const [expandedBuildReviews,setExpandedBuildReviews]=useState<Set<string>>(()=>new Set());
  const [expandedProductReviews,setExpandedProductReviews]=useState<Set<string>>(()=>new Set());
  const [returnWindowNow,setReturnWindowNow]=useState<number|null>(null);
  const activeProductReviewDrafts = useRef<Set<string>>(new Set());
  const pendingOrderRefresh = useRef(false);
  const returnsInitialized = useRef(false);
  const refreshOrdersSafely = useCallback(() => {
    if (activeProductReviewDrafts.current.size > 0) {
      pendingOrderRefresh.current = true;
      return;
    }
    router.refresh();
  }, [router]);
  const updateProductReviewDraft = useCallback((itemId: string, active: boolean) => {
    const next = new Set(activeProductReviewDrafts.current);
    if (active) next.add(itemId);
    else next.delete(itemId);
    activeProductReviewDrafts.current = next;
    if (next.size === 0 && pendingOrderRefresh.current) {
      pendingOrderRefresh.current = false;
      router.refresh();
    }
  }, [router]);
  useEffect(() => {
    if (kind !== "orders") return;
    const refreshTime = () => setReturnWindowNow(Date.now());
    refreshTime();
    const timer = window.setInterval(refreshTime, 30_000);
    return () => window.clearInterval(timer);
  }, [kind]);

  useEffect(() => {
    if (kind !== "orders") return;
    const supabase = getBrowserClient();
    const channel = supabase.channel("customer-order-fulfillment")
      .on("postgres_changes", { event: "*", schema: "public", table: "order_fulfillment_history" }, refreshOrdersSafely)
      .subscribe();
    const fallback = window.setInterval(refreshOrdersSafely, 20000);
    return () => { window.clearInterval(fallback); void supabase.removeChannel(channel); };
  }, [kind, refreshOrdersSafely]);
  useEffect(()=>{
    if(kind!=="orders")return;
    const c=new AbortController();let sequence=0;
    async function load(){
      const run=++sequence;
      const isInitialLoad=!returnsInitialized.current;
      if(isInitialLoad){setReturnsLoading(true);setReturnsError(null);}
      try{
        const ids=new Set<string>();const blockedIds=new Set<string>();const blockedItemIds=new Set<string>();let page=0;
        do{
          const result=await returnFetch<{requests:{order_id:string;order_item_id:string;return_scope:"item"|"build";status:string}[];hasMore:boolean}>(`/api/returns?summary=1&page=${page}`,undefined,c.signal);
          for(const request of result.requests){
            if(isReturnRequestBlockingRating(request.status))ids.add(request.order_id);
            if(isReturnRequestBlockingRating(request.status)){
              if(request.return_scope==="build")blockedIds.add(request.order_id);
              else blockedItemIds.add(request.order_item_id);
            }
          }
          if(!result.hasMore)break;
          page++;
        }while(page<=1000);
        if(!c.signal.aborted&&run===sequence){
          setReturnOrderIds([...ids]);
          setReturnRatingBlockedOrderIds([...blockedIds]);
          setReturnRatingBlockedItemIds([...blockedItemIds]);
          setReturnsError(null);
        }
      }catch(e){
        if(!c.signal.aborted&&run===sequence&&isInitialLoad){
          setReturnsError(e instanceof Error?e.message:"Could not load returns.");
        }
      }finally{
        if(!c.signal.aborted&&run===sequence&&isInitialLoad){
          returnsInitialized.current=true;
          setReturnsLoading(false);
        }
      }
    }
    const refresh=()=>{void load();};refresh();
    window.addEventListener("lnr:returns-updated",refresh);window.addEventListener("focus",refresh);
    return()=>{c.abort();window.removeEventListener("lnr:returns-updated",refresh);window.removeEventListener("focus",refresh);};
  },[kind,reloadReturns]);
  const effectiveOrders=orders.map(o=>cancelledIds.has(o.id)?{...o,status:"cancelled" as const}:o);
  const effectiveRegistrations=registrations.map(reg=>cancelledIds.has(reg.id)?{...reg,status:"cancelled" as const}:reg);
  const visibleRegistrations=filterAccountEvents(effectiveRegistrations,eventFilter);
  const visibleOrders=filterAccountOrders(effectiveOrders,filter,returnOrderIds,query);
  function openReturn(order:OrderRow,returnableItems:NonNullable<OrderRow["order_items"]>){
    if(order.custom_build_id&&returnableItems.length)setReturnItem({order,item:returnableItems[0]});
    else if(returnableItems.length===1)setReturnItem({order,item:returnableItems[0]});
    else if(returnableItems.length)setReturnOrder({...order,order_items:returnableItems});
    else setNotice("There are no products in this order with an open return/refund option.");
  }


  function toggleBuildReview(orderId:string){
    setExpandedBuildReviews(current=>{
      const next=new Set(current);
      if(next.has(orderId))next.delete(orderId);else next.add(orderId);
      return next;
    });
  }

  function toggleProductReview(itemId:string){
    if(expandedProductReviews.has(itemId)) updateProductReviewDraft(itemId, false);
    setExpandedProductReviews(current=>{
      const next=new Set(current);
      if(next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  async function confirmCancellation(){
    if(!cancel||pending)return;
    setPending(true);setError(null);
    try{
      const result=await cancelAccountItem(kind==='orders'?'order':'event',cancel.id);
      if(result.error){setError(result.error);return;}
      const refundFollowUp = result.refundFollowUp ?? null;
      if(refundFollowUp){
        setRefundFollowUp(refundFollowUp);
        setNotice(refundFollowUp.type === "event" ? "Your GCash refund request will remain in Refunds until LNR completes the transfer." : "Your GCash refund request will remain in Returns / Refunds until LNR completes the transfer.");
        setCancel(null);
        return;
      }
      setCancelledIds(old=>new Set([...old,cancel.id]));
      setNotice(kind==='orders'?'Order cancelled successfully.':'Registration cancelled successfully.');
      if(refundFollowUp)setRefundFollowUp(refundFollowUp);
      setCancel(null);
      if(!refundFollowUp)router.refresh();
    }catch{setError('Cancellation could not be completed. Please try again.');}
    finally{setPending(false);}
  }
  return <><section className={`${styles.card} ${kind==='orders'?styles.orderHistoryPanel:""}`}><h2 className={styles.cardTitle}>{kind==='orders'?'Order history':'Event registrations'}</h2>
    {notice?<p className={styles.notice} role="status">{notice}</p>:null}
    {kind==='orders'?<div className={styles.toolbar}><div className={styles.filters} role="group" aria-label="Filter orders">{ACCOUNT_ORDER_FILTERS.map(([key,label])=><button type="button" key={key} aria-pressed={filter===key} className={filter===key?styles.selectedFilter:styles.filter} onClick={()=>setFilter(key)}>{label}<span>{filterAccountOrders(effectiveOrders,key,returnOrderIds).length}</span></button>)}</div><label className={styles.search}>Search orders<input aria-label="Search orders" placeholder="Order number or product" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>:null}
    {kind==='events'?<div className={styles.toolbar}><div className={styles.filters} role="group" aria-label="Filter event registrations">{ACCOUNT_EVENT_FILTERS.map(([key,label])=><button type="button" key={key} aria-pressed={eventFilter===key} className={eventFilter===key?styles.selectedFilter:styles.filter} onClick={()=>setEventFilter(key)}>{label}<span>{filterAccountEvents(effectiveRegistrations,key).length}</span></button>)}</div></div>:null}
    {kind==='orders'&&filter==='returns'&&returnsLoading?<p role="status">Loading returns…</p>:null}
    {kind==='orders'&&filter==='returns'&&returnsError?<p className={styles.error} role="alert">{returnsError} <button type="button" onClick={()=>setReloadReturns(v=>v+1)}>Try again</button></p>:null}
    {kind==='orders'?(visibleOrders.length?<ul className={`${styles.list} ${styles.orderList}`}>{visibleOrders.map((order) => {
      const stage=currentOrderStage(order);
      const stageLabel=ORDER_STAGE_LABELS[stage]??"Order placed";
      const stageStartedAt=orderStageStartedAt(order,stage);
      const amountStatusLabel=order.gcash_refund_pending?"Refund Pending":order.status==="completed"
        ? order.fulfillment_method==="pickup"?"Picked Up":"Delivered"
        : order.status==="cancelled"?"Cancelled"
          : order.status==="shipping"?"In Progress":"Processing";
      const amountStatusClass=order.gcash_refund_pending?styles.waiting:order.status==="completed"
        ? styles.confirmed
        : order.status==="cancelled"?styles.cancelled
          : order.status==="shipping"?styles.shipping:styles.waiting;
      const items=order.order_items??[];
      const returnableItems=getReturnableOrderItems(order.id,Boolean(order.custom_build_id),Boolean(order.build_review),items);
      const hasOrderWideReturnRequest=returnRatingBlockedOrderIds.includes(order.id);
      const canRateProducts=canReviewOrderProducts(order) && !returnsLoading && !returnsError;
      const canRateBuild=!hasOrderWideReturnRequest && !returnsLoading && !returnsError;
      const itemCanBeRated=(itemId:string)=>!hasOrderWideReturnRequest&&!returnRatingBlockedItemIds.includes(itemId);
      return <li
        key={order.id}
        className={`${styles.row} ${styles.orderRow}`}
        onClick={(event) => {
          const target = event.target;
          if (target instanceof Element && target.closest("a, button, input, select, textarea, summary, details, [data-stop-order-navigation]")) return;
          router.push(`/profile/orders/${order.id}`);
        }}
      >
        <div className={styles.orderPreviewMain}>
          {order.custom_build_id ? (
            <span className={styles.buildLabel}>
              <svg className={styles.buildLabelIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                <path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.28 7.28 0 0 0-1.63-.94l-.36-2.54A.49.49 0 0 0 13.89 2h-3.78a.49.49 0 0 0-.49.42L9.26 4.96c-.59.23-1.14.55-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.71 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.12.21.37.3.61.22l2.39-.96c.49.39 1.04.71 1.63.94l.36 2.54c.04.24.25.42.49.42h3.78c.24 0 .45-.18.49-.42l.36-2.54c.59-.23 1.14-.55 1.63-.94l2.39.96c.24.08.49-.01.61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" />
              </svg>
              <span>Custom Build</span>
            </span>
          ) : null}
          <div className={styles.orderPreviewItems}>
            {items.length?items.map((item,index)=><div key={item.id} className={styles.orderItemReviewRow}>
              <OrderItemPreview item={item} orderId={order.id} orderNumber={index===0?order.order_number:undefined} orderDate={index===0?date(order.created_at):undefined}/>

            </div>):<p className={styles.emptyItem}>No item details were saved for this order.</p>}
          </div>
          <div className={styles.orderStatusActions}>
            <div className={styles.orderProgressStrip}>
              <strong>{stageLabel}</strong>
              <span className={styles.orderStageTime}>{stageStartedAt? `As of ${date(stageStartedAt)}`:"Status timestamp unavailable"}</span>
            </div>
            <div className={styles.orderActionButtons} data-stop-order-navigation>
              {order.status === "pending" || order.status === "shipping" ? (
                <button
                  type="button"
                  className={styles.orderCancelButton}
                  disabled={!canCancelCustomerOrder(order)}
                  title={!canCancelCustomerOrder(order) ? "Cancellation is unavailable after the order has been approved for fulfillment." : undefined}
                  onClick={()=>{setError(null);setCancel({id:order.id,name:order.order_number});}}
                >
                  Cancel
                </button>
              ) : null}
              {returnWindowNow !== null && isOrderWithinReturnWindow(order, returnWindowNow) && returnableItems.length ? (
                <button type="button" className={styles.orderReturnButton} onClick={()=>openReturn(order,returnableItems)}>
                  Refund/Return
                </button>
              ) : null}
              {order.status === "completed" && order.custom_build_id && canRateBuild ? (
                <button
                  type="button"
                  className={styles.orderRateButton}
                  aria-expanded={expandedBuildReviews.has(order.id)}
                  aria-controls={"build-review-" + order.id}
                  onClick={()=>toggleBuildReview(order.id)}
                >
                  {order.build_review?.status === "approved"
                    ? expandedBuildReviews.has(order.id) ? "Hide review" : "View review"
                    : order.build_review?.status === "rejected" ? "Update review" : "Rate"}
                </button>
              ) : null}
              {canRateProducts && !order.custom_build_id ? items.filter(item=>item.product_id && itemCanBeRated(item.id)).map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={styles.orderRateButton}
                  title={"Rate " + item.product_name}
                  aria-label={"Rate " + item.product_name}
                  aria-expanded={expandedProductReviews.has(item.id)}
                  aria-controls={"product-review-" + item.id}
                  onClick={()=>toggleProductReview(item.id)}
                >
                  {item.product_review?.status === "approved"
                    ? expandedProductReviews.has(item.id) ? "Hide rating" : "View rating"
                    : item.product_review?.status === "rejected" ? "Update rating" : "Rate"}
                </button>
              )) : null}
            </div>
          </div>
          {canRateProducts && !order.custom_build_id ? items.filter(item=>item.product_id && itemCanBeRated(item.id) && expandedProductReviews.has(item.id)).map(item => (
            <div key={item.id} id={"product-review-" + item.id} className={styles.orderBuildReview} data-stop-order-navigation>
              <ProductReviewPanel
                productId={item.product_id!}
                orderId={order.id}
                review={item.product_review??null}
                onDraftStateChange={active => updateProductReviewDraft(item.id, active)}
              />
            </div>
          )) : null}
          {order.status === "completed" && order.custom_build_id && canRateBuild && expandedBuildReviews.has(order.id) ? (
            <div id={`build-review-${order.id}`} className={styles.orderBuildReview} data-stop-order-navigation>
              <BuildReviewForm orderId={order.id} review={order.build_review ?? null}/>
            </div>
          ) : null}
        </div>
        <div className={styles.amount}>
          <div className={styles.amountContent}>
            <div className={styles.amountSummary}>
              <strong>{money(Number(order.total))}</strong>
              <span>{order.payment_method==="gcash"?"GCash":order.payment_method==="cod"?"Cash on Delivery":"Cash"}</span>
              <span>Payment: {accountPaymentLabel(order)}</span>
              <span className={`${styles.badge} ${amountStatusClass}`}>{amountStatusLabel}</span>
            </div>
            <div className={styles.amountActions}>
              <Link href={`/profile/orders/${order.id}`} className={styles.orderDetailsLink}>View order details →</Link>
            </div>
          </div>
        </div>
        
      </li>;
    })}</ul>:<p className={styles.empty}>{orders.length?"No orders match this filter or search.":"No orders yet."} <Link href="/products">Browse products</Link>.</p>):(visibleRegistrations.length?<ul className={`${styles.list} ${styles.eventGlanceList}`}>{visibleRegistrations.map(reg=>{
      const canViewAnnouncements=canViewEventAnnouncements(reg, Date.now());
      const recentEventAnnouncements=canViewAnnouncements?eventAnnouncements.filter(announcement=>announcement.event_id===reg.event_id).slice(0,3):[];
      const paymentLabel=reg.gcash_refund_pending?'Refund pending':reg.status==='cancelled'?'Cancelled':reg.attendance_status==='completed'?'Completed':reg.payment_status==='paid'?'Confirmed':reg.payment_status==='rejected'?'Payment rejected':reg.proof_screenshot_url?'Awaiting review':'Awaiting payment';
      const paymentClass=reg.gcash_refund_pending?styles.waiting:reg.status==='cancelled'?styles.cancelled:reg.payment_status==='paid'?styles.confirmed:reg.payment_status==='rejected'?styles.payRejected:styles.waiting;
      return <li key={reg.id} className={styles.eventGlanceCard} onClick={(event)=>{const target=event.target;if(target instanceof Element&&target.closest("a,button,input,select,textarea,[data-stop-event-navigation]"))return;router.push(`/profile/events/${encodeURIComponent(reg.id)}`);}}>
        <div className={styles.eventGlanceMain}>
          <img src={reg.event?.banner_image_url??PRODUCT_PLACEHOLDER_SRC} alt={reg.event?.title??'Event'} className={styles.eventGlanceImage}/>
          <div className={styles.eventGlanceInfo}>
            <div className={styles.eventGlanceTitleRow}>
              <h3><Link className={styles.eventGlanceTitleLink} href={`/profile/events/${encodeURIComponent(reg.id)}`} onClick={event=>event.stopPropagation()}>{reg.event?.title??'Event'}</Link></h3>
              {reg.event?.category?<span className={styles.eventGlanceCategory}>{reg.event.category}</span>:null}
            </div>
            <p><strong>Date:</strong> {reg.event?date(reg.event.event_date):'Date to be announced'}</p>
            <p><strong>Location:</strong> {reg.event?.location??'To be announced'}</p>
            <p><strong>Rider:</strong> {reg.rider_name}</p>
            <div className={styles.eventGlanceMeta}>{reg.category?<span>{reg.category}</span>:null}<span>{reg.registration_code}</span></div>
          </div>
        </div>
        <aside className={styles.eventGlanceAside}>
          <div className={styles.eventGlancePayment}>
            <strong>{money(Number(reg.amount_paid))}</strong>
            <span className={`${styles.badge} ${paymentClass}`}>{paymentLabel}</span>
            <small>{reg.payment_method==='gcash'?'GCash':'Cash on Delivery'}</small>
          </div>
          <div className={styles.eventGlanceActions} data-stop-event-navigation>
            <Link href={`/profile/events/${encodeURIComponent(reg.id)}`} className={styles.eventInfoLink}>View Event Info <span aria-hidden="true">→</span></Link>
            {!reg.gcash_refund_pending && reg.status==="registered" ? <button type="button" className={styles.preview} onClick={()=>setTicket(reg)}>View E-Ticket</button> : null}
            {canCancelEventRegistration(reg)?<button type="button" className={styles.cancelButton} onClick={()=>{setError(null);setCancel({id:reg.id,name:reg.event?.title??reg.registration_code});}}>Cancel</button>:null}
          </div>
        </aside>
        {canViewAnnouncements ? <section className={styles.eventAnnouncements} aria-label={`Recent announcements for ${reg.event?.title??'this event'}`}>
          <div className={styles.eventAnnouncementsHeading}><strong>Recent announcements</strong><span>{recentEventAnnouncements.length? `${recentEventAnnouncements.length} latest` : 'No updates'}</span></div>
          {recentEventAnnouncements.length?recentEventAnnouncements.map(announcement=><article key={announcement.id} className={styles.eventAnnouncement}>
            <div><strong>{announcement.title}</strong><time dateTime={announcement.created_at}>{date(announcement.created_at)}</time></div>
            <p>{announcement.message}</p>
          </article>):<p className={styles.noEventAnnouncements}>There are no announcements for this event yet.</p>}
        </section> : null}
      </li>;
    })}</ul>:<p className={styles.empty}>{registrations.length?"No event registrations match this filter.":"No registrations yet."} <Link href="/events">Browse events</Link>.</p>)}
  </section>
  {returnOrder?<Modal title="Choose an item to return" onClose={()=>setReturnOrder(null)}><h2 className={styles.confirmTitle}>Choose an item</h2><p className={styles.confirmText}>Select the product to request a return/refund or check its review status.</p><div className={styles.returnPicker}>{returnOrder.order_items?.map(item=><button type="button" key={item.id} onClick={()=>{setReturnItem({order:returnOrder,item});setReturnOrder(null);}}>{item.product_name}<span>Quantity: {item.quantity}</span></button>)}</div></Modal>:null}
  {returnItem?<ReturnItemDialog key={returnItem.item.id} order={returnItem.order} item={returnItem.item} onClose={()=>setReturnItem(null)}/>:null}
  {ticket?<EventTicketDialog registration={ticket} open onClose={()=>setTicket(null)} />:null}
  {cancel?<Modal title="Confirm cancellation" onClose={()=>{if(!pending)setCancel(null);}} busy={pending}><h2 className={styles.confirmTitle}>Confirm Cancellation?</h2><p className={styles.confirmText}>Your {kind==='orders'?'order':'registration'} for <strong>{cancel.name}</strong> will be cancelled. {kind==='orders'?"A GCash order with submitted payment proof or verified payment will move temporarily to Returns / Refunds. It becomes Cancelled only after the refund transfer is completed.":"A GCash event registration with submitted payment proof or verified payment will move temporarily to Refunds. It becomes Cancelled only after the refund transfer is completed."}</p>{error?<p className={styles.error} role="alert">{error}</p>:null}<div className={styles.confirmActions}><button type="button" className={styles.keep} onClick={()=>setCancel(null)} disabled={pending}>Keep it</button><button type="button" className={styles.danger} onClick={confirmCancellation} disabled={pending}>{pending?'Cancelling…':'Confirm cancellation'}</button></div></Modal>:null}
  {refundFollowUp?<CustomerGcashRefundDetails key={refundFollowUp.type+refundFollowUp.id} type={refundFollowUp.type} resourceId={refundFollowUp.id} reference={refundFollowUp.reference} autoOpen onSubmitted={()=>router.refresh()} onDismiss={()=>{setRefundFollowUp(null);router.refresh();}}/>:null}
  </>;
}
