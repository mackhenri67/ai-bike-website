"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { OrderRow } from "@/lib/data/types";
import { cancelAccountItem } from "@/app/profile/account-actions";
import { canCancelCustomerOrder } from "@/lib/account-orders";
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
 const canCancel=canCancelCustomerOrder(order)&&!cancelled;
 const canReturn=order.status==="completed"&&items.length>0;
 function openReturn(){
  if(!items.length)return;
  if(order.custom_build_id||items.length===1)setReturnItem(items[0]);
  else setChooseItem(true);
 }
 async function confirmCancellation(){
  if(cancelPending||!canCancel)return;
  setCancelPending(true);setCancelError(null);
  try{
   const result=await cancelAccountItem("order",order.id);
   if(result.error){setCancelError(result.error);return;}
   setConfirmCancel(false);setCancelled(true);
   const shouldOpenRefund=order.payment_method==="gcash"&&Number(order.total)>0&&order.payment_status==="paid";
   if(shouldOpenRefund)setRefundOpen(true);
   else router.refresh();
  }catch{setCancelError("The order could not be cancelled. Please try again.");}
  finally{setCancelPending(false);}
 }
 return <>
  <div className={styles.actions}>
   {canReturn?<button type="button" className={styles.returnButton} onClick={openReturn}>Return / Refund</button>:null}
   {canCancel?<button type="button" className={styles.cancelButton} onClick={()=>{setCancelError(null);setConfirmCancel(true);}}>Cancel Order</button>:null}
   {cancelled?<span className={styles.success} role="status">Order cancelled</span>:null}
   {(order.status==="cancelled"||cancelled)&&order.payment_method==="gcash"&&Number(order.total)>0&&(order.payment_status==="paid"||order.payment_status==="refunded")?
    <CustomerGcashRefundDetails type="order" resourceId={order.id} reference={order.order_number} autoOpen={refundOpen} onDismiss={()=>{setRefundOpen(false);router.refresh();}}/> : null}
  </div>
  {confirmCancel?<div className={styles.overlay} role="presentation">
   <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="cancel-order-title">
    <h2 id="cancel-order-title">Cancel this order?</h2>
    <p>Are you sure you want to cancel order <strong>{order.order_number}</strong>? The order will be cancelled and its reserved stock will be restored.</p>
    {order.payment_status==="paid"?<p className={styles.paymentNote}>{order.payment_method==="gcash"?"After cancellation, submit the GCash account details where you want any applicable refund sent. The refund is not complete until the shop uploads the transfer receipt.":"This cancellation does not automatically issue a refund. Contact LNR Cycle Center to arrange any applicable refund."}</p>:null}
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
    <div className={styles.itemChoices}>{items.map(item=><button type="button" key={item.id} onClick={()=>{setReturnItem(item);setChooseItem(false);}}><strong>{item.product_name}</strong><span>Quantity: {item.quantity}</span></button>)}</div>
    <div className={styles.dialogActions}><button type="button" className={styles.keepButton} onClick={()=>setChooseItem(false)}>Close</button></div>
   </section>
  </div>:null}
  {returnItem?<ReturnItemDialog key={returnItem.id} order={order} item={returnItem} onClose={()=>setReturnItem(null)}/>:null}
 </>;
}
