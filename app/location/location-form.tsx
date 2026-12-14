"use client";

import { useActionState, useState } from "react";
import { saveCustomerLocation } from "./actions";
import LocationPicker from "@/components/customer/LocationPicker";
import styles from "./page.module.css";

type LocationFormProps = {
  initial: {
    latitude: number;
    longitude: number;
    address: string;
    label: string | null;
    landmark: string | null;
  } | null;
  /** Sanitized in-app path to continue to after saving. */
  next: string;
  deliveryRecipientName: string;
  customerPhone: string;
};

export default function LocationForm({
  initial,
  next,
  deliveryRecipientName,
  customerPhone,
}: LocationFormProps) {
  const [state, formAction, isSaving] = useActionState(saveCustomerLocation, {
    error: null,
  });
  const [locationPending, setLocationPending] = useState(false);

  return (
    <form action={formAction} noValidate className={styles.form}>
      <input type="hidden" name="next" value={next} />

      <LocationPicker
        initial={initial}
        deliveryRecipientName={deliveryRecipientName}
        customerPhone={customerPhone}
        onPendingChange={setLocationPending}
      />

      <div className={styles.formFooter}>
        <div className={styles.footerCopy}>
          <span className={styles.footerIcon} aria-hidden="true">✓</span>
          <p>Your contact number and delivery location will be saved securely to your account.</p>
        </div>

        {state.error ? (
          <p role="alert" className={styles.formError}>
            {state.error}
          </p>
        ) : null}

        <button
          type="submit"
          className={styles.submitButton}
          disabled={isSaving || locationPending}
        >
          {isSaving
            ? "Saving delivery details…"
            : locationPending
              ? "Confirming location…"
              : "Save Delivery Details"}
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </form>
  );
}
