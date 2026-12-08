"use client";

import { useEffect, useRef, useState } from "react";
import type { EventRegistrationRow } from "@/lib/data/types";
import EventTicketCard from "./EventTicketCard";
import styles from "./EventTicketDialog.module.css";

export default function EventTicketDialog({
  registration,
}: {
  registration: EventRegistrationRow;
}) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function closeDialog() {
    setOpen(false);
  }

  function printTicket() {
    window.print();
  }

  return (
    <>
      <button
        type="button"
        className={styles.openButton}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        View your e-ticket <span aria-hidden="true">↓</span>
      </button>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-label="Event entry pass"
        onCancel={(event) => {
          event.preventDefault();
          closeDialog();
        }}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDialog();
        }}
      >
        <div className={styles.dialogContent}>
          <button
            type="button"
            className={styles.printButton}
            onClick={printTicket}
            aria-label="Print e-ticket"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5.5 7V2.75h9V7M5.5 14H4a1.75 1.75 0 0 1-1.75-1.75v-3.5A1.75 1.75 0 0 1 4 7h12a1.75 1.75 0 0 1 1.75 1.75v3.5A1.75 1.75 0 0 1 16 14h-1.5" />
              <path d="M5.5 11.5h9v5.75h-9zM14.5 9.75h.01" />
            </svg>
            Print
          </button>
          <button
            type="button"
            className={styles.close}
            onClick={closeDialog}
            aria-label="Close e-ticket"
          >
            ×
          </button>

          <div className={styles.ticketSurface}>
            <EventTicketCard registration={registration} />
          </div>
        </div>
      </dialog>
    </>
  );
}
