"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { submitProductReview } from "@/app/profile/product-review-actions";
import type { CustomerProductOwnReview, CustomerProductReviewSummary } from "@/lib/data/types";
import styles from "./ProductReviews.module.css";

function Stars({ rating, label }: { rating: number; label?: string }) {
  return <span className={styles.stars} aria-label={label ?? `${rating} out of 5 stars`}>
    {Array.from({ length: 5 }, (_, index) => <span key={index} className={index < rating ? styles.starFilled : styles.starEmpty} aria-hidden="true">★</span>)}
  </span>;
}

function ReviewForm({ productId, orderId, existingReview }: {
  productId: string;
  orderId: string;
  existingReview: CustomerProductOwnReview | null;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [rating, setRating] = useState(existingReview?.rating ?? 5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !formRef.current) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const data = new FormData(formRef.current);
    data.set("rating", String(rating));
    try {
      const result = await submitProductReview(data);
      if (result.error) setError(result.error);
      else {
        setSuccess("Your product review has been published. Thank you!");
        router.refresh();
      }
    } catch {
      setError("Your review could not be submitted. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form ref={formRef} className={styles.form} onSubmit={handleSubmit}>
    <input type="hidden" name="productId" value={productId}/>
    <input type="hidden" name="orderId" value={orderId}/>
    <h3>{existingReview?.status === "rejected" ? "Update your review" : "Write a product review"}</h3>
    <p className={styles.formHint}>Only customers with a completed purchase of this product can submit a review.</p>
    {existingReview?.status === "rejected" && existingReview.admin_note
      ? <p className={styles.adminNote}>Shop note: {existingReview.admin_note}</p>
      : null}
    <fieldset className={styles.ratingField} disabled={busy}>
      <legend>Your rating</legend>
      <div className={styles.ratingChoices}>
        {[1,2,3,4,5].map(value=><label key={value} className={rating>=value?styles.ratingActive:styles.ratingChoice}>
          <input type="radio" name="rating" value={value} checked={rating===value} onChange={()=>setRating(value)}/>
          <span aria-hidden="true">★</span><span className={styles.srOnly}>{value} stars</span>
        </label>)}
        <span className={styles.ratingValue}>{rating}/5</span>
      </div>
    </fieldset>
    <label className={styles.label}>Your review
      <textarea name="reviewText" minLength={5} maxLength={600} required defaultValue={existingReview?.status==="rejected"?existingReview.review_text:""} placeholder="Share your experience with this product." disabled={busy}/>
    </label>
    <label className={styles.consent}>
      <input type="checkbox" name="publicConsent" required disabled={busy}/>
      I agree that my display name, rating, and review will be shown publicly on this product page.
    </label>
    {error?<p className={styles.error} role="alert">{error}</p>:null}
    {success?<p className={styles.success} role="status">{success}</p>:null}
    <button className={styles.submit} type="submit" disabled={busy}>{busy?"Submitting…":existingReview?.status==="rejected"?"Update review":"Submit review"}</button>
  </form>;
}

export function ProductReviewPanel({
  productId,
  orderId,
  review,
}: {
  productId: string;
  orderId: string;
  review: CustomerProductOwnReview | null;
}) {
  if (review?.status === "approved") {
    return <div className={styles.ownReview}>
      <strong>Your product rating</strong>
      <Stars rating={review.rating}/>
      <p>{review.review_text}</p>
    </div>;
  }
  return <ReviewForm
    productId={productId}
    orderId={review?.status === "rejected" ? review.order_id : orderId}
    existingReview={review}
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
          </article>):<p className={styles.empty}>No product reviews yet. Be the first eligible customer to share feedback.</p>}
        </div>
        <aside className={styles.reviewFormSide}>
          {ownReview?.status==="approved"
            ? <div className={styles.ownReview}><strong>You have reviewed this product</strong><Stars rating={ownReview.rating}/><p>{ownReview.review_text}</p></div>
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
