"use client";

import { useRef } from "react";
import styles from "./ProofOfDeliveryViewer.module.css";

type ProofOfDeliveryViewerProps = {
  photos: string[];
  note?: string | null;
};

export default function ProofOfDeliveryViewer({
  photos,
  note,
}: ProofOfDeliveryViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => dialogRef.current?.showModal()}
      >
        View Proof of Delivery
      </button>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="proof-of-delivery-title"
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            dialogRef.current?.close();
          }
        }}
      >
        <div className={styles.window}>
          <header className={styles.header}>
            <div>
              <p className={styles.eyebrow}>DELIVERY CONFIRMATION</p>
              <h2 id="proof-of-delivery-title">Proof of Delivery</h2>
            </div>
            <button
              type="button"
              className={styles.close}
              onClick={() => dialogRef.current?.close()}
              aria-label="Close proof of delivery"
            >
              ×
            </button>
          </header>
          <div className={styles.content}>
            <p className={styles.provided}>Provided by LNR Cycle Center</p>
            {note ? <p className={styles.note}>{note}</p> : null}
            {photos.length ? (
              <div className={styles.photoGrid}>
                {photos.map((src, index) => (
                  <a
                    className={styles.photo}
                    href={src}
                    target="_blank"
                    rel="noreferrer"
                    key={src}
                  >
                    <img src={src} alt={`Proof of delivery photo ${index + 1}`} />
                    <span>Photo {index + 1}</span>
                  </a>
                ))}
              </div>
            ) : (
              <p className={styles.empty}>No delivery photos were attached.</p>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
