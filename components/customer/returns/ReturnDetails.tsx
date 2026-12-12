"use client";
import {RETURN_LABELS,returnEvidenceUrl,formatReturnAmount,type ReturnRecord} from "@/lib/returns/types";
import styles from "./Returns.module.css";
export const returnDate=(s:string)=>new Date(s).toLocaleString("en-PH",{timeZone:"Asia/Manila",dateStyle:"medium",timeStyle:"short"});
export default function ReturnDetails({request:r,admin=false}:{request:ReturnRecord;admin?:boolean}){
 return <div className={styles.details}><div className={styles.statusHeading}><span className={styles.badge} data-status={r.status}>{RETURN_LABELS[r.status]}</span><span className={styles.muted}>Submitted {returnDate(r.created_at)}</span></div>
 {r.status==="cancelled"?null:<ol className={styles.progress} aria-label="Return request progress">{[{label:"Submitted",done:true},{label:"Shop review",done:["approved","rejected","return_selected","received","refunded"].includes(r.status)},{label:"Return item",done:["return_selected","received","refunded"].includes(r.status)},{label:"Refund",done:r.status==="refunded"}].map((step,i)=><li key={step.label} data-done={step.done}><span className={styles.progressDot}>{step.done?"✓":i+1}</span><span>{step.label}</span></li>)}</ol>}
 {r.return_scope==='build'?<><h3>Whole custom bike build</h3><p className={styles.muted}>All components in this order are included in this return/refund request.</p>{r.order?.order_items?<ul>{r.order.order_items.map((part,index)=><li key={index}>{part.product_name} × {part.quantity}</li>)}</ul>:null}</>:null}
 <p className={styles.amountLine}><span>{r.return_scope==="build"?"Build value (after discount, excluding delivery)":"Original item value"}</span><strong>{formatReturnAmount(r)}</strong></p>
 <h3>Reason for request</h3><p className={styles.pre}>{r.reason}</p>
 {r.review_note?<><h3>Admin response</h3><p className={styles.pre}>{r.review_note}</p></>:null}
 {r.reviewed_at?<p className={styles.muted}>Reviewed {returnDate(r.reviewed_at)}</p>:null}
 {r.status==="cancelled"?<p className={styles.notice}>You cancelled this request. LNR has stopped processing it. Product ratings are available again for this order.</p>:null}
 {r.return_method?<><h3>Return arrangement</h3><p>{r.return_method==="rider_pickup"?"Rider pickup requested":"Drop-off at the physical store"}</p>{r.pickup_details?<p className={styles.pre}>{r.pickup_details}</p>:<p className={styles.muted}>LNR Cycle Center, Karangahan Boulevard, Tabaco City, Albay.</p>}</>:null}
 {r.refund_reference?<><h3>Refund record</h3><p className={styles.pre}>{r.refund_reference}</p></>:null}
 {admin&&r.refund_receipt_path?<><h3>Refund receipt screenshot</h3><a href={"/api/admin/returns/"+encodeURIComponent(r.id)+"/refund-receipt"} target="_blank" rel="noopener noreferrer"><img src={"/api/admin/returns/"+encodeURIComponent(r.id)+"/refund-receipt"} alt="Uploaded refund receipt screenshot" loading="lazy" style={{display:"block",maxWidth:"100%",maxHeight:360,objectFit:"contain",borderRadius:8,border:"1px solid #e5e7eb"}}/></a></>:null}
 <h3>Submitted photos and videos</h3><div className={styles.mediaGrid}>{r.evidence?.map(f=><figure key={f.id}>{f.mime_type.startsWith("video/")?<video controls preload="metadata" src={returnEvidenceUrl(f.id,admin)} aria-label={f.file_name}/>:<img src={returnEvidenceUrl(f.id,admin)} alt="Submitted return evidence" loading="lazy"/>}<figcaption><a href={returnEvidenceUrl(f.id,admin)} target="_blank" rel="noopener noreferrer">{f.file_name}</a></figcaption></figure>)}</div>
 <p className={styles.muted}>If a video does not play in this browser, open its filename to view or download it.</p>
 {r.events?.length?<details className={styles.history}><summary>Request history</summary><ol>{[...r.events].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)).map((h,i)=><li key={h.created_at+i}><strong>{RETURN_LABELS[h.status as keyof typeof RETURN_LABELS]??h.status}</strong><span>{returnDate(h.created_at)}</span>{h.note?<p>{h.note}</p>:null}</li>)}</ol></details>:null}</div>;
}
