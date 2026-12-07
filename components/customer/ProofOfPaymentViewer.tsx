"use client";

import { useRef } from "react";
import styles from "./ProofOfPaymentViewer.module.css";

export default function ProofOfPaymentViewer({ src }: { src: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => dialogRef.current?.showModal()}
      >
        View Proof of Payment
      </button>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="proof-of-payment-title"
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            dialogRef.current?.close();
          }
        }}
      >
        <div className={styles.window}>
          <header className={styles.header}>
            <div>
              <p className={styles.eyebrow}>PAYMENT VERIFICATION</p>
              <h2 id="proof-of-payment-title">Proof of Payment</h2>
            </div>
            <button
              type="button"
              className={styles.close}
              onClick={() => dialogRef.current?.close()}
              aria-label="Close proof of payment"
            >
              ×
            </button>
          </header>
          <div className={styles.imageArea}>
            <img src={src} alt="Customer-provided proof of payment" />
          </div>
        </div>
      </dialog>
    </>
  );
}
