"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getBrowserClient } from "@/lib/supabase/client";
import Link from "next/link";
import type { EventAnnouncementRow, EventRegistrationRow, OrderRow } from "@/lib/data/types";
import { cancelAccountItem } from "@/app/profile/account-actions";
import { accountPaymentLabel } from "@/lib/account-payment";
import EventTicketCard from "./EventTicketCard";
import BuildReviewForm from "./BuildReviewForm";
import { ReturnItemDialog } from "./returns/ReturnOrderItem";
import { filterAccountOrders, ACCOUNT_ORDER_FILTERS, type AccountOrderFilter, filterAccountEvents, ACCOUNT_EVENT_FILTERS, type AccountEventFilter, canCancelCustomerOrder, isOrderWithinReturnWindow } from "@/lib/account-orders";
import { returnFetch } from "@/lib/returns/client";
import { PRODUCT_PLACEHOLDER_SRC } from "./data";
import styles from "./AccountPanel.module.css";
const money=(v:number)=>new Intl.NumberFormat("en-PH",{style:"currency",currency:"PHP"}).format(v);
const date=(v:string)=>new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",dateStyle:"medium",timeStyle:"short"});
const ORDER_STAGE_LABELS:Record<string,string>={order_placed:"Order placed",to_pack:"Approved · To pack",packing:"Packing",ready_for_dispatch:"Ready for dispatch",out_for_delivery:"Out for delivery",parts_preparation:"Parts preparation",assembly:"Bike assembly",quality_check:"Quality check",ready_for_pickup:"Ready for pickup",picked_up:"Picked up",delivered:"Delivered",cancelled:"Cancelled"};
function currentOrderStage(order:OrderRow):string{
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
function Modal({ title, children, onClose, busy=false, ticketStyle=false }: { title: string; children: ReactNode; onClose:()=>void; busy?:boolean; ticketStyle?:boolean }) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous;};},[]);
  return <dialog ref={ref} className={`${styles.dialog} ${ticketStyle ? styles.ticketDialog : ""}`} aria-label={title} onCancel={(event)=>{event.preventDefault();if(!busy)onClose();}} onClose={()=>{if(!ref.current?.open)onClose();}} onClick={(event)=>{if(!busy&&event.target===event.currentTarget)onClose();}}><div className={styles.dialogContent}><button type="button" className={styles.close} onClick={onClose} disabled={busy} aria-label="Close dialog">×</button>{children}</div></dialog>;
}
function OrderItemPreview({item,orderDate}:{item:NonNullable<OrderRow["order_items"]>[number];orderDate?:string}) {
  const image=item.product?.product_images?.find(candidate=>candidate.is_primary)?.url??item.product?.product_images?.[0]?.url??PRODUCT_PLACEHOLDER_SRC;
  const options=[item.size,item.color].filter(value=>value&&!["One Size","Default","Standard"].includes(value)).join(" · ");
  const content=<>
    <img src={image} alt="" />
    <span className={styles.orderItemCopy}>
      <strong>{item.product_name}</strong>
      <span>Quantity: {item.quantity}</span>
      {options?<small className={styles.orderItemOptions}>{options}</small>:null}
      {orderDate?<small className={styles.orderDateLine}>Order Date: {orderDate}</small>:null}
      <small className={styles.itemDetailsHint}>{item.product_id?"View item details":"Product page unavailable"}</small>
    </span>
  </>;
  return item.product_id
    ? <Link href={`/products/by-id/${encodeURIComponent(item.product_id)}`} className={styles.orderItemPreview} aria-label={`View ${item.product_name} product page`}>{content}</Link>
    : <div className={styles.orderItemPreview}>{content}</div>;
}
export default function AccountPanel({ kind, orders=[], registrations=[], initialTicketCode }: { kind:"orders"|"events";orders?:OrderRow[];registrations?:EventRegistrationRow[];eventAnnouncements?:EventAnnouncementRow[]; initialTicketCode?:string }) {
  const router=useRouter();const [ticket,setTicket]=useState<EventRegistrationRow|null>(() => registrations.find((reg) => reg.registration_code === initialTicketCode) ?? null);const [cancel,setCancel]=useState<{id:string;name:string}|null>(null);const [pending,setPending]=useState(false);const [error,setError]=useState<string|null>(null);
  const [filter,setFilter]=useState<AccountOrderFilter>("all");
  const [query,setQuery]=useState("");
  const [eventFilter,setEventFilter]=useState<AccountEventFilter>("all");
  const [returnOrderIds,setReturnOrderIds]=useState<string[]>([]);
  const [returnsLoading,setReturnsLoading]=useState(false);
  const [returnsError,setReturnsError]=useState<string|null>(null);
  const [reloadReturns,setReloadReturns]=useState(0);
  const [cancelledIds,setCancelledIds]=useState<Set<string>>(()=>new Set());
  const [notice,setNotice]=useState("");
  const [returnOrder,setReturnOrder]=useState<OrderRow|null>(null);
  const [returnItem,setReturnItem]=useState<{order:OrderRow;item:NonNullable<OrderRow["order_items"]>[number]}|null>(null);
  const [expandedBuildReviews,setExpandedBuildReviews]=useState<Set<string>>(()=>new Set());
  const [returnWindowNow,setReturnWindowNow]=useState<number|null>(null);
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
      .on("postgres_changes", { event: "*", schema: "public", table: "order_fulfillment_history" }, () => router.refresh())
      .subscribe();
    const fallback = window.setInterval(() => router.refresh(), 20000);
    return () => { window.clearInterval(fallback); void supabase.removeChannel(channel); };
  }, [kind, router]);
  useEffect(()=>{
    if(kind!=="orders")return;
    const c=new AbortController();let sequence=0;
    async function load(){
      const run=++sequence;setReturnsLoading(true);setReturnsError(null);
      try{
        const ids=new Set<string>();let page=0;
        do{
          const result=await returnFetch<{requests:{order_id:string}[];hasMore:boolean}>(`/api/returns?summary=1&page=${page}`,undefined,c.signal);
          for(const request of result.requests)ids.add(request.order_id);
          if(!result.hasMore)break;
          page++;
        }while(page<=1000);
        if(!c.signal.aborted&&run===sequence)setReturnOrderIds([...ids]);
      }catch(e){if(!c.signal.aborted&&run===sequence)setReturnsError(e instanceof Error?e.message:"Could not load returns.");}
      finally{if(!c.signal.aborted&&run===sequence)setReturnsLoading(false);}
    }
    const refresh=()=>{void load();};refresh();
    window.addEventListener("lnr:returns-updated",refresh);window.addEventListener("focus",refresh);
    return()=>{c.abort();window.removeEventListener("lnr:returns-updated",refresh);window.removeEventListener("focus",refresh);};
  },[kind,reloadReturns]);
  const effectiveOrders=orders.map(o=>cancelledIds.has(o.id)?{...o,status:"cancelled" as const}:o);
  const effectiveRegistrations=registrations.map(reg=>cancelledIds.has(reg.id)?{...reg,status:"cancelled" as const}:reg);
  const visibleRegistrations=filterAccountEvents(effectiveRegistrations,eventFilter);
  const visibleOrders=filterAccountOrders(effectiveOrders,filter,returnOrderIds,query);
  function openReturn(order:OrderRow){
    const items=order.order_items??[];
    if(order.custom_build_id&&items.length)setReturnItem({order,item:items[0]});
    else if(items.length===1)setReturnItem({order,item:items[0]});
    else if(items.length)setReturnOrder(order);
    else setNotice("The order items could not be loaded. Refresh this page or contact the shop.");
  }


  function toggleBuildReview(orderId:string){
    setExpandedBuildReviews(current=>{
      const next=new Set(current);
      if(next.has(orderId))next.delete(orderId);else next.add(orderId);
      return next;
    });
  }

  async function confirmCancellation(){if(!cancel||pending)return;setPending(true);setError(null);try{const result=await cancelAccountItem(kind==='orders'?'order':'event',cancel.id);if(result.error)setError(result.error);else{setCancelledIds(old=>new Set([...old,cancel.id]));setNotice(kind==='orders'?'Order cancelled successfully.':'Registration cancelled successfully.');setCancel(null);router.refresh();}}catch{setError('Cancellation could not be completed. Please try again.');}finally{setPending(false);}}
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
      const amountStatusLabel=order.status==="completed"
        ? order.fulfillment_method==="pickup"?"Picked Up":"Delivered"
        : order.status==="cancelled"?"Cancelled"
          : order.status==="shipping"?"In Progress":"Processing";
      const amountStatusClass=order.status==="completed"
        ? styles.confirmed
        : order.status==="cancelled"?styles.cancelled
          : order.status==="shipping"?styles.shipping:styles.waiting;
      const items=order.order_items??[];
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
          {order.custom_build_id?<span className={styles.buildLabel}>Custom Build</span>:null}
          <div className={styles.orderPreviewItems}>
            {items.length?items.map((item,index)=><OrderItemPreview key={item.id} item={item} orderDate={index===0?date(order.created_at):undefined}/>):<p className={styles.emptyItem}>No item details were saved for this order.</p>}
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
              {returnWindowNow !== null && isOrderWithinReturnWindow(order, returnWindowNow) && items.length ? (
                <button type="button" className={styles.orderReturnButton} onClick={()=>openReturn(order)}>
                  Refund/Return
                </button>
              ) : null}
              {order.status === "completed" ? (
                <button
                  type="button"
                  className={styles.orderRateButton}
                  disabled={!order.custom_build_id}
                  title={!order.custom_build_id ? "Product reviews are not available yet; custom bike builds can be rated here." : undefined}
                  aria-expanded={expandedBuildReviews.has(order.id)}
                  aria-controls={`build-review-${order.id}`}
                  onClick={()=>toggleBuildReview(order.id)}
                >
                  {order.build_review?.status === "approved"
                    ? expandedBuildReviews.has(order.id) ? "Hide review" : "View review"
                    : order.build_review?.status === "rejected" ? "Update review" : "Rate"}
                </button>
              ) : null}
            </div>
          </div>
          {order.status === "completed" && order.custom_build_id && expandedBuildReviews.has(order.id) ? (
            <div id={`build-review-${order.id}`} className={styles.orderBuildReview}>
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
    })}</ul>:<p className={styles.empty}>{orders.length?"No orders match this filter or search.":"No orders yet."} <Link href="/products">Browse products</Link>.</p>):(visibleRegistrations.length?<ul className={styles.list}>{visibleRegistrations.map(reg=>{
      return <li key={reg.id} className={styles.row}>
        <img src={reg.event?.banner_image_url??PRODUCT_PLACEHOLDER_SRC} alt={reg.event?.title??'Event'} className={styles.eventImage}/>
        <div className={styles.eventInfo}>
          <h3>{reg.event?.title??'Event'}</h3>
          <p>{reg.event?date(reg.event.event_date):'Date to be announced'}</p>
          <p>Rider: {reg.rider_name}</p>
          <p className={styles.meta}>{reg.registration_code}</p>
        </div>
        <div className={styles.amount}>
          <strong>{money(Number(reg.amount_paid))}</strong>
          <span className={`${styles.badge} ${reg.status==='cancelled'?styles.cancelled:reg.payment_status==='paid'?styles.confirmed:styles.waiting}`}>{reg.status==='cancelled'?'Cancelled':reg.payment_status==='paid'?'Confirmed':reg.payment_status==='rejected'?'Payment rejected':reg.proof_screenshot_url?'Awaiting review':'Awaiting payment'}</span>
        </div>
        <div className={styles.actions}>
          <Link href={`/profile/events/${encodeURIComponent(reg.id)}`} className={styles.eventDetailsLink}>View Event Details</Link>
          <button type="button" className={styles.preview} onClick={()=>setTicket(reg)}>View Ticket</button>
          {reg.status!=='cancelled'?<button type="button" className={styles.cancelButton} onClick={()=>{setError(null);setCancel({id:reg.id,name:reg.event?.title??reg.registration_code});}}>Cancel</button>:null}
        </div>
      </li>;
    })}</ul>:<p className={styles.empty}>{registrations.length?"No event registrations match this filter.":"No registrations yet."} <Link href="/events">Browse events</Link>.</p>)}
  </section>
  {returnOrder?<Modal title="Choose an item to return" onClose={()=>setReturnOrder(null)}><h2 className={styles.confirmTitle}>Choose an item</h2><p className={styles.confirmText}>Select the product to request a return/refund or check its review status.</p><div className={styles.returnPicker}>{returnOrder.order_items?.map(item=><button type="button" key={item.id} onClick={()=>{setReturnItem({order:returnOrder,item});setReturnOrder(null);}}>{item.product_name}<span>Quantity: {item.quantity}</span></button>)}</div></Modal>:null}
  {returnItem?<ReturnItemDialog key={returnItem.item.id} order={returnItem.order} item={returnItem.item} onClose={()=>setReturnItem(null)}/>:null}
  {ticket?<Modal title="Event entry pass" ticketStyle onClose={()=>setTicket(null)}><div className={styles.ticketSurface}><EventTicketCard registration={ticket}/></div></Modal>:null}
  {cancel?<Modal title="Confirm cancellation" onClose={()=>{if(!pending)setCancel(null);}} busy={pending}><h2 className={styles.confirmTitle}>Confirm Cancellation?</h2><p className={styles.confirmText}>Your {kind==='orders'?'order':'registration'} for <strong>{cancel.name}</strong> will be cancelled. If you already paid, contact the shop to arrange any applicable refund.</p>{error?<p className={styles.error} role="alert">{error}</p>:null}<div className={styles.confirmActions}><button type="button" className={styles.keep} onClick={()=>setCancel(null)} disabled={pending}>Keep it</button><button type="button" className={styles.danger} onClick={confirmCancellation} disabled={pending}>{pending?'Cancelling…':'Confirm cancellation'}</button></div></Modal>:null}
  </>;
}
