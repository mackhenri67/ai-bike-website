"use client";
import { useState } from "react";
import { removeBuildReview, saveCustomerReviewReply } from "@/app/admin/(shell)/customers/review-actions";
import type { AdminBuildReview } from "@/lib/data/customer/build-reviews";
import type { AdminProductReview } from "@/lib/data/customer/product-reviews";
import styles from "./CustomerBuildReviewsManager.module.css";

type ReviewKind = "custom-build" | "product";

export default function CustomerBuildReviewsManager({ initialReviews, initialProductReviews }: {
  initialReviews: AdminBuildReview[];
  initialProductReviews: AdminProductReview[];
}) {
  const [section, setSection] = useState<ReviewKind>("custom-build");
  const [buildReviews, setBuildReviews] = useState(initialReviews);
  const [productReviews, setProductReviews] = useState(initialProductReviews);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveReply(kind: ReviewKind, id: string, currentReply: string | null) {
    if (busyId) return;
    const key = kind + ":" + id;
    const reply = replyDrafts[key] ?? currentReply ?? "";
    if (reply.trim().length > 1500) { setError("Replies must be 1,500 characters or fewer."); return; }
    setBusyId(id); setError(null); setNotice(null);
    try {
      const result = await saveCustomerReviewReply(kind, id, reply);
      if (result.error) setError(result.error);
      else {
        if (kind === "custom-build") setBuildReviews((items) => items.map((item) => item.id === id ? { ...item, admin_reply: result.reply } : item));
        else setProductReviews((items) => items.map((item) => item.id === id ? { ...item, admin_reply: result.reply } : item));
        setReplyDrafts((items) => ({ ...items, [key]: result.reply ?? "" }));
        setNotice("Reply saved. The customer can now see your response with their review.");
      }
    } catch { setError("The reply could not be saved. Please try again."); }
    finally { setBusyId(null); }
  }

  async function confirmRemove(id: string) {
    if (busyId) return;
    setBusyId(id); setError(null); setNotice(null);
    try {
      const result = await removeBuildReview(id);
      if (result.error) setError(result.error);
      else { setBuildReviews((items) => items.filter((item) => item.id !== id)); setRemoveId(null); setNotice("Custom-build review removed."); }
    } catch { setError("The review could not be removed. Please try again."); }
    finally { setBusyId(null); }
  }

  return <section className={styles.wrap} aria-label="Customer reviews">
    <div className={styles.reviewTabs} role="tablist" aria-label="Review type">
      <button type="button" role="tab" aria-selected={section === "custom-build"} className={section === "custom-build" ? styles.reviewTabActive : styles.reviewTab} onClick={() => setSection("custom-build")}>Custom Builds <span>{buildReviews.length}</span></button>
      <button type="button" role="tab" aria-selected={section === "product"} className={section === "product" ? styles.reviewTabActive : styles.reviewTab} onClick={() => setSection("product")}>Products <span>{productReviews.length}</span></button>
    </div>
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    {notice ? <p role="status" className={styles.notice}>{notice}</p> : null}
    {section === "custom-build" && !buildReviews.length ? <p className={styles.empty}>No customer custom-build reviews have been submitted yet.</p> : null}
    {section === "product" && !productReviews.length ? <p className={styles.empty}>No customer product reviews have been submitted yet.</p> : null}
    {section === "custom-build" ? buildReviews.map((review) => {
      const key = "custom-build:" + review.id, reply = replyDrafts[key] ?? review.admin_reply ?? "";
      return <article className={styles.card} key={review.id}>
        <div className={styles.photoWrap}>{review.image_url ? <img src={review.image_url} alt="Customer custom-build review" /> : <span>Photo unavailable</span>}</div>
        <div className={styles.content}>
          <div className={styles.top}><div><strong>{review.customer_name}</strong><p>{review.customer_email ?? "No email"} · {review.order_number}</p></div><span className={review.status === "approved" ? styles.published : styles.legacy}>{review.status === "approved" ? "Published" : review.status}</span></div>
          <div className={styles.stars} aria-label={`${review.rating} out of 5 stars`}>{Array.from({length:5},(_,i)=><span key={i} className={i<review.rating?styles.star:styles.starEmpty}>★</span>)}</div>
          <p className={styles.reviewText}>{review.review_text}</p>
          <p className={styles.date}>{new Date(review.created_at).toLocaleString("en-PH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Manila"})}</p>
          <label className={styles.replyLabel} htmlFor={`build-review-reply-${review.id}`}>Reply to customer</label>
          <textarea id={`build-review-reply-${review.id}`} className={styles.replyInput} value={reply} maxLength={1500} onChange={(e)=>setReplyDrafts((items)=>({...items,[key]:e.target.value}))} placeholder="Write a response from LNR Cycle Center…" disabled={Boolean(busyId)}/>
          <div className={styles.replyFooter}><small>{reply.length}/1500 · The customer can see this reply.</small><button type="button" className={styles.replyButton} onClick={()=>void saveReply("custom-build",review.id,review.admin_reply)} disabled={Boolean(busyId)||reply.trim()===(review.admin_reply??"").trim()}>{busyId===review.id?"Saving…":"Save reply"}</button></div>
          {removeId===review.id ? <div className={styles.confirm}><span>Remove this review from the homepage and customer records?</span><div><button type="button" onClick={()=>setRemoveId(null)} disabled={busyId===review.id}>Keep review</button><button type="button" className={styles.removeButton} onClick={()=>void confirmRemove(review.id)} disabled={busyId===review.id}>{busyId===review.id?"Removing…":"Confirm remove"}</button></div></div> : <button type="button" className={styles.removeButton} onClick={()=>setRemoveId(review.id)} disabled={Boolean(busyId)}>Remove review</button>}
        </div>
      </article>;
    }) : null}
    {section === "product" ? productReviews.map((review) => {
      const key = "product:" + review.id, reply = replyDrafts[key] ?? review.admin_reply ?? "";
      return <article className={styles.card} key={review.id}>
        <div className={styles.photoWrap}>{review.image_url ? <img src={review.image_url} alt={`Customer review photo for ${review.product_name}`} /> : <span>No photo attached</span>}</div>
        <div className={styles.content}>
          <div className={styles.top}><div><strong>{review.customer_name}</strong><p>{review.customer_email ?? "No email"} · {review.product_name} · {review.order_number}</p></div><span className={review.status === "approved" ? styles.published : styles.legacy}>{review.status === "approved" ? "Published" : review.status}</span></div>
          <div className={styles.stars} aria-label={`${review.rating} out of 5 stars`}>{Array.from({length:5},(_,i)=><span key={i} className={i<review.rating?styles.star:styles.starEmpty}>★</span>)}</div>
          <p className={styles.reviewText}>{review.review_text}</p>
          <p className={styles.date}>{new Date(review.created_at).toLocaleString("en-PH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Manila"})}</p>
          <label className={styles.replyLabel} htmlFor={`product-review-reply-${review.id}`}>Reply to customer</label>
          <textarea id={`product-review-reply-${review.id}`} className={styles.replyInput} value={reply} maxLength={1500} onChange={(e)=>setReplyDrafts((items)=>({...items,[key]:e.target.value}))} placeholder="Write a response from LNR Cycle Center…" disabled={Boolean(busyId)}/>
          <div className={styles.replyFooter}><small>{reply.length}/1500 · The customer can see this reply.</small><button type="button" className={styles.replyButton} onClick={()=>void saveReply("product",review.id,review.admin_reply)} disabled={Boolean(busyId)||reply.trim()===(review.admin_reply??"").trim()}>{busyId===review.id?"Saving…":"Save reply"}</button></div>
        </div>
      </article>;
    }) : null}
  </section>;
}
