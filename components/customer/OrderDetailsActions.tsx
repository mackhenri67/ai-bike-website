"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { OrderRow } from "@/lib/data/types";
import { cancelAccountItem } from "@/app/profile/account-actions";
import { canCancelCustomerOrder, getReturnableOrderItems } from "@/lib/account-orders";
import { ReturnItemDialog } from "@/components/customer/returns/ReturnOrderItem";
import CustomerGcashRefundDetails from "./GcashRefundDetails";
import styles from "./OrderDetailsActions.module.css";
type OrderItem = NonNullable<OrderRow["order_items"]>[number];
export default function OrderDetailsActions({ order }: { order: OrderRow }) {
 const router=useRouter();
 const [confirmCancel,setConfirmCancel]=useState(false);
 const [cancelPending,setCancelPending]=useState(false);
 const [cancelError,setCancelError]=useState<string|null>(null);
 const [cancelled,setCancelled]=useState(false);
 const [refundOpen,setRefundOpen]=useState(false);
 const [chooseItem,setChooseItem]=useState(false);
 const [returnItem,setReturnItem]=useState<OrderItem|null>(null);
 const items=order.order_items??[];
 const returnableItems=getReturnableOrderItems(order.id,Boolean(order.custom_build_id),Boolean(order.build_review),items);
 const canCancel=canCancelCustomerOrder(order)&&!cancelled;
 const paymentStatus=String(order.payment_status??"").trim().toLowerCase();
 const proofStatus=String(order.payment_receipt?.status??"").trim().toLowerCase();
 const refundableOrderStatuses=new Set(["pending","pending_verification","awaiting_verification","submitted","processing","paid","refunded","approved","verified","success","successful"]);
 const submittedProofStatuses=new Set(["pending","pending_verification","awaiting_verification","submitted","processing","paid","refunded","approved","verified","success","successful"]);
 const hasGcashPaymentSubmission=order.payment_method==="gcash"&&Number(order.total)>0&&
  (order.gcash_refund_pending===true||refundableOrderStatuses.has(paymentStatus)||submittedProofStatuses.has(proofStatus));
 const settledPaymentStatuses=new Set(["paid","refunded","approved","verified","success","successful"]);
 const canContinueGcashPayment=order.payment_method==="gcash"&&order.status==="pending"&&order.gcash_refund_pending!==true&&
  Number(order.total)>0&&!settledPaymentStatuses.has(paymentStatus)&&
  (!order.payment_receipt||proofStatus==="rejected");
 const paymentContinuationHref=canContinueGcashPayment?"/gcash-payment/"+encodeURIComponent(order.order_number):null;
 const canReturn=order.status==="completed"&&returnableItems.length>0;
 function openReturn(){
  if(!returnableItems.length)return;
  if(order.custom_build_id||returnableItems.length===1)setReturnItem(returnableItems[0]);
  else setChooseItem(true);
 }
 async function confirmCancellation(){
  if(cancelPending||!canCancel)return;
  setCancelPending(true);setCancelError(null);
  try{
   const result=await cancelAccountItem("order",order.id);
   if(result.error){setCancelError(result.error);return;}
   setConfirmCancel(false);
   if(result.refundFollowUp?.type==="order"){
    setRefundOpen(true);
    return;
   }
   setCancelled(true);
   router.refresh();
  }catch{setCancelError("The order could not be cancelled. Please try again.");}
  finally{setCancelPending(false);}
 }
 return <>
  <div className={styles.actions}>
   {canReturn?<button type="button" className={styles.returnButton} onClick={openReturn}>Return / Refund</button>:null}
   {canCancel?<button type="button" className={styles.cancelButton} onClick={()=>{setCancelError(null);setConfirmCancel(true);}}>Cancel Order</button>:null}
   {cancelled?<span className={styles.success} role="status">Order cancelled</span>:null}
   {(order.gcash_refund_pending===true||(order.status==="cancelled"&&hasGcashPaymentSubmission)||refundOpen)?
    <CustomerGcashRefundDetails type="order" resourceId={order.id} reference={order.order_number} autoOpen={refundOpen} paymentContinuationHref={paymentContinuationHref} onSubmitted={()=>router.refresh()} onDismiss={()=>{setRefundOpen(false);router.refresh();}}/> : null}
  </div>
  {confirmCancel?<div className={styles.overlay} role="presentation">
   <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="cancel-order-title">
    <h2 id="cancel-order-title">Cancel this order?</h2>
    <p>Are you sure you want to cancel order <strong>{order.order_number}</strong>? The order’s reserved stock will be restored when cancellation is finalized.</p>
    {hasGcashPaymentSubmission?<p className={styles.paymentNote}>{order.payment_method==="gcash"?"After you confirm, a second window will request your GCash account name, mobile number and optional QR code. Cancellation is finalized only when you submit those details; LNR uploads the transfer receipt after the refund is settled.":"This cancellation does not automatically issue a refund. Contact LNR Cycle Center to arrange any applicable refund."}</p>:null}
    {cancelError?<p className={styles.error} role="alert">{cancelError}</p>:null}
    <div className={styles.dialogActions}>
     <button type="button" className={styles.keepButton} onClick={()=>setConfirmCancel(false)} disabled={cancelPending}>Keep Order</button>
     <button type="button" className={styles.confirmButton} onClick={confirmCancellation} disabled={cancelPending}>{cancelPending?"Cancelling…":"Confirm Cancellation"}</button>
    </div>
   </section>
  </div>:null}
  {chooseItem?<div className={styles.overlay} role="presentation">
   <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="choose-return-item-title">
    <h2 id="choose-return-item-title">Choose an item</h2>
    <p>Select the product you want to return or check the status of an existing request.</p>
    <div className={styles.itemChoices}>{returnableItems.map(item=><button type="button" key={item.id} onClick={()=>{setReturnItem(item);setChooseItem(false);}}><strong>{item.product_name}</strong><span>Quantity: {item.quantity}</span></button>)}</div>
    <div className={styles.dialogActions}><button type="button" className={styles.keepButton} onClick={()=>setChooseItem(false)}>Close</button></div>
   </section>
  </div>:null}
  {returnItem?<ReturnItemDialog key={returnItem.id} order={order} item={returnItem} onClose={()=>setReturnItem(null)}/>:null}
 </>;
}
