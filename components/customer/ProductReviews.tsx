"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { submitProductReview } from "@/app/profile/product-review-actions";
import type { CustomerProductOwnReview, CustomerProductReviewSummary } from "@/lib/data/types";
import styles from "./ProductReviews.module.css";
import reviewFormStyles from "./BuildReviewForm.module.css";

function Stars({ rating, label }: { rating: number; label?: string }) {
  return <span className={styles.stars} aria-label={label ?? `${rating} out of 5 stars`}>
    {Array.from({ length: 5 }, (_, index) => <span key={index} className={index < rating ? styles.starFilled : styles.starEmpty} aria-hidden="true">★</span>)}
  </span>;
}

function ReviewForm({ productId, orderId, existingReview, onDraftStateChange }: {
  productId: string;
  orderId: string;
  existingReview: CustomerProductOwnReview | null;
  onDraftStateChange?: (active: boolean) => void;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const initialRating = existingReview?.rating ?? 5;
  const [rating, setRating] = useState(initialRating);
  const [reviewText, setReviewText] = useState(existingReview?.status === "rejected" ? existingReview.review_text : "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !formRef.current) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const data = new FormData(formRef.current);
    data.set("rating", String(rating));
    data.set("reviewText", reviewText);
    if (consent) data.set("publicConsent", "on");
    else data.delete("publicConsent");
    if (photoFile) data.set("photo", photoFile);
    else data.delete("photo");
    try {
      const result = await submitProductReview(data);
      if (result.error) setError(result.error);
      else {
        setSuccess("Your review is now live. Thank you for sharing your experience!");
        formRef.current?.reset();
        setRating(5);
        setReviewText("");
        setPhotoFile(null);
        setConsent(false);
        setPhotoName("");
        onDraftStateChange?.(false);
        router.refresh();
      }
    } catch {
      setError("Your review could not be submitted. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form ref={formRef} className={reviewFormStyles.form} onSubmit={handleSubmit} data-stop-order-navigation onClick={(event) => event.stopPropagation()}>
    <input type="hidden" name="productId" value={productId}/>
    <input type="hidden" name="orderId" value={orderId}/>
    <div className={reviewFormStyles.heading}>
      <strong>{existingReview?.status === "rejected" ? "Update your product review" : "Review this product"}</strong>
      <span>Your review and photo will be published as soon as you submit.</span>
    </div>
    {existingReview?.status === "rejected" && existingReview.admin_note
      ? <p className={styles.adminNote}>Shop note: {existingReview.admin_note}</p>
      : null}
    {existingReview?.admin_reply ? <div className={styles.adminReply}><strong>Reply from LNR Cycle Center</strong><p>{existingReview.admin_reply}</p></div> : null}
    <fieldset className={reviewFormStyles.ratingField} disabled={busy}>
      <legend>Your rating</legend>
      <div className={reviewFormStyles.stars}>
        {[1,2,3,4,5].map(value=><label key={value} className={rating>=value?reviewFormStyles.starActive:reviewFormStyles.star}>
          <input type="radio" name="rating" value={value} checked={rating===value} onChange={()=>{setRating(value);onDraftStateChange?.(true);}}/>
          <span aria-hidden="true">★</span><span className={reviewFormStyles.srOnly}>{value} {value===1?"star":"stars"}</span>
        </label>)}
        <span className={reviewFormStyles.ratingValue}>{rating} / 5</span>
      </div>
    </fieldset>
    <label className={reviewFormStyles.label}>Your review
      <textarea
        name="reviewText"
        minLength={5}
        maxLength={600}
        required
        disabled={busy}
        value={reviewText}
        onChange={event => { setReviewText(event.target.value); onDraftStateChange?.(true); }}
        placeholder="How was this product?"
      />
    </label>
    <label className={reviewFormStyles.upload}>
      <span className={reviewFormStyles.uploadIcon} aria-hidden="true">＋</span>
      <span><strong>{photoName||"Attach a photo of this product (optional)"}</strong><small>JPG, PNG or WebP · up to 5 MB</small></span>
      <input
        name="photo"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        aria-label="Product review photo"
        onClick={event => { event.stopPropagation(); onDraftStateChange?.(true); }}
        onChange={event => {
          event.stopPropagation();
          const file = event.target.files?.[0] ?? null;
          setPhotoFile(file);
          setPhotoName(file?.name ?? "");
          if (file) onDraftStateChange?.(true);
        }}
      />
    </label>
    <label className={reviewFormStyles.consent}>
      <input
        type="checkbox"
        name="publicConsent"
        required
        disabled={busy}
        checked={consent}
        onChange={event => { setConsent(event.target.checked); onDraftStateChange?.(true); }}
      />
      I agree that my review, display name, and product photo (if attached) will be displayed publicly on this product page.
    </label>
    {error?<p className={reviewFormStyles.error} role="alert">{error}</p>:null}
    {success?<p className={reviewFormStyles.success} role="status">{success}</p>:null}
    <button className={reviewFormStyles.submit} type="submit" disabled={busy}>{busy?"Publishing…":existingReview?.status==="rejected"?"Publish updated review":"Publish review"}</button>
  </form>;
}

export function ProductReviewPanel({
  productId,
  orderId,
  review,
  onDraftStateChange,
}: {
  productId: string;
  orderId: string;
  review: CustomerProductOwnReview | null;
  onDraftStateChange?: (active: boolean) => void;
}) {
  if (review?.status === "approved") {
    return <div className={styles.ownReview}>
      <strong>Your product rating</strong>
      <Stars rating={review.rating}/>
      <p>{review.review_text}</p>
            {review.admin_reply ? <div className={styles.adminReply}><strong>Reply from LNR Cycle Center</strong><p>{review.admin_reply}</p></div> : null}
      {review.image_url ? <img className={styles.reviewPhoto} src={review.image_url} alt="Customer-submitted product photo"/> : null}
    </div>;
  }
  return <ReviewForm
    productId={productId}
    orderId={review?.status === "rejected" ? review.order_id : orderId}
    existingReview={review}
    onDraftStateChange={onDraftStateChange}
  />;
}

export default function ProductReviews({
  productId, productSlug, reviews, averageRating, reviewCount,
  eligibleOrderId, ownReview, isSignedIn,
}: {
  productId: string;
  productSlug: string;
  reviews: CustomerProductReviewSummary[];
  averageRating: number | null;
  reviewCount: number;
  eligibleOrderId: string | null;
  ownReview: CustomerProductOwnReview | null;
  isSignedIn: boolean;
}) {
  const reviewOrderId = ownReview?.status === "rejected" ? ownReview.order_id : eligibleOrderId;
  return <section className={styles.section} aria-labelledby="product-reviews-title">
    <div className={styles.container}>
      <div className={styles.headingRow}>
        <div>
          <p className={styles.eyebrow}>CUSTOMER FEEDBACK</p>
          <h2 id="product-reviews-title">Product reviews</h2>
          <p className={styles.description}>Reviews from customers who purchased this product.</p>
        </div>
        <div className={styles.summary}>
          {averageRating !== null ? <strong>{averageRating.toFixed(1)} <span>/ 5</span></strong> : <strong>—</strong>}
          <Stars rating={Math.round(averageRating ?? 0)} label={averageRating===null?"No ratings yet":`Average rating ${averageRating.toFixed(1)} out of 5`}/>
          <small>{reviewCount} {reviewCount===1?"review":"reviews"}</small>
        </div>
      </div>

      <div className={styles.contentGrid}>
        <div className={styles.reviewList}>
          {reviews.length ? reviews.map(review=><article key={review.id} className={styles.reviewCard}>
            <div className={styles.reviewTop}>
              <div><strong>{review.display_name}</strong><small>Verified purchase</small></div>
              <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString("en-PH",{timeZone:"Asia/Manila",year:"numeric",month:"short",day:"numeric"})}</time>
            </div>
            <Stars rating={review.rating}/>
            <p>{review.review_text}</p>
            {review.image_url ? (
              <img
                className={styles.reviewPhoto}
                src={review.image_url}
                alt={`Photo shared with ${review.display_name}'s product review`}
                loading="lazy"
              />
            ) : null}
            {review.admin_reply ? (
              <div className={styles.adminReply}>
                <strong>Reply from LNR Cycle Center</strong>
                <p>{review.admin_reply}</p>
              </div>
            ) : null}
          </article>):<p className={styles.empty}>No product reviews yet. Be the first eligible customer to share feedback.</p>}
        </div>
        <aside className={styles.reviewFormSide}>
          {ownReview?.status==="approved"
            ? <div className={styles.ownReview}><strong>You have reviewed this product</strong><Stars rating={ownReview.rating}/><p>{ownReview.review_text}</p>
      {ownReview.admin_reply ? <div className={styles.adminReply}><strong>Reply from LNR Cycle Center</strong><p>{ownReview.admin_reply}</p></div> : null}</div>
            : reviewOrderId
              ? <ReviewForm productId={productId} orderId={reviewOrderId} existingReview={ownReview}/>
              : <div className={styles.eligibility}>
                  <strong>Purchased this product?</strong>
                  <p>Sign in and complete an order containing this product to leave a verified review.</p>
                  {!isSignedIn?<Link href={`/login?next=${encodeURIComponent(`/products/${productSlug}`)}`}>Sign in to review →</Link>:null}
                </div>}
        </aside>
      </div>
    </div>
  </section>;
}
