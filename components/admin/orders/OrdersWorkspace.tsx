"use client";
import {useEffect,useState} from "react";
import {useSearchParams,useRouter} from "next/navigation";
import type {OrderRow} from "@/lib/data/types";
import {ORDER_STATUS_TABS,orderMatchesKind,type OrderView,type OrderManagementTab} from "@/lib/order-management";
import OrdersManager from "./OrdersManager";
import GcashCancellationRefundQueue from "./GcashCancellationRefundQueue";
import ReturnsManager from "../returns/ReturnsManager";
import ManualOrderDialog from "./ManualOrderDialog";
import styles from "./OrdersManager.module.css";
export default function OrdersWorkspace({initialOrders,error,canManageRefunds=false}:{initialOrders:OrderRow[];error?:string|null;canManageRefunds?:boolean}){
 const params=useSearchParams();const router=useRouter();const [manual,setManual]=useState(false);
 const kind:OrderView=params.get('kind')==='custom'?'custom':'all';
 const raw=params.get('tab');const tab:OrderManagementTab=raw==='refunds'?'returns':ORDER_STATUS_TABS.find(([key])=>key===raw)?.[0]??'all';
 useEffect(()=>{
  if(tab!=='returns')return;
  const timer=window.setInterval(()=>router.refresh(),15000);
  return()=>window.clearInterval(timer);
 },[tab,router]);
 function select(nextKind:OrderView,nextTab:OrderManagementTab){router.replace('/admin/orders?'+new URLSearchParams({kind:nextKind,tab:nextTab}),{scroll:false});}
 return <><div className={styles.workspaceTop}><div className={styles.kindSwitch} role="group" aria-label="Order type">{([['all','All'],['custom','Custom Bikes']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={kind===key} onClick={()=>select(key,tab)}>{label}</button>)}</div><button type="button" className={styles.manualButton} onClick={()=>setManual(true)}>＋ Manual order</button></div>
 <div className={styles.statusFilters} role="group" aria-label="Filter orders by status">{ORDER_STATUS_TABS.map(([key,label])=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>select(kind,key)}>{label}</button>)}</div>
 {tab==='returns'?<><GcashCancellationRefundQueue orders={initialOrders.filter(o=>orderMatchesKind(o,kind))} canManageRefunds={canManageRefunds}/><ReturnsManager key={kind} kind={kind} canManageReturns={canManageRefunds}/></>:<><p className={styles.workspaceHint}>Online orders and in-store sales are grouped by placement date (Philippine time). Mark online orders Completed only after delivery.</p><OrdersManager key={kind} initialOrders={initialOrders.filter(o=>orderMatchesKind(o,kind))} error={error} activeTab={tab} canManageRefunds={canManageRefunds}/></>}
 {manual?<ManualOrderDialog kind={kind==='custom'?'custom':'parts'} onClose={()=>setManual(false)} onSaved={()=>{setManual(false);select(kind,'completed');router.refresh();}}/>:null}
 </>;
}
