"use client";

import { useEffect, useState } from "react";
import styles from "./ProofOfDeliveryViewer.module.css";

type ProofOfDeliveryViewerProps = {
  photos: string[];
  note?: string | null;
};

export default function ProofOfDeliveryViewer({
  photos,
  note,
}: ProofOfDeliveryViewerProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (photos.length > 1 && event.key === "ArrowRight") {
        setActiveIndex((current) => (current + 1) % photos.length);
      }
      if (photos.length > 1 && event.key === "ArrowLeft") {
        setActiveIndex((current) => (current - 1 + photos.length) % photos.length);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, photos.length]);

  if (!photos.length && !note) return null;

  const showPrevious = () => setActiveIndex((current) => (current - 1 + photos.length) % photos.length);
  const showNext = () => setActiveIndex((current) => (current + 1) % photos.length);

  return (
    <>
      <div className={styles.proofLinks}>
        {photos.length ? (
          <button type="button" className={styles.link} onClick={() => { setActiveIndex(0); setOpen(true); }}>
            View Proof of Delivery{photos.length > 1 ? ` (${photos.length} photos)` : ""}
          </button>
        ) : null}
        {note ? <p className={styles.note}>{note}</p> : null}
      </div>

      {open && photos.length ? (
        <div
          className={styles.backdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className={styles.viewer} role="dialog" aria-modal="true" aria-label="Proof of delivery photos">
            <button type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="Close proof of delivery">×</button>
            {photos.length > 1 ? (
              <>
                <button type="button" className={styles.previous} onClick={showPrevious} aria-label="Previous photo">
                  <span aria-hidden="true">‹</span>
                </button>
                <button type="button" className={styles.next} onClick={showNext} aria-label="Next photo">
                  <span aria-hidden="true">›</span>
                </button>
              </>
            ) : null}
            <img
              className={styles.photo}
              src={photos[activeIndex]}
              alt={`Proof of delivery photo ${activeIndex + 1} of ${photos.length}`}
              draggable={false}
            />
            {photos.length > 1 ? (
              <span className={styles.counter} aria-live="polite">{activeIndex + 1} / {photos.length}</span>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
