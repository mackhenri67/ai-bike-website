"use client";

import { useEffect, useRef, useState } from "react";
import type { EventRegistrationRow } from "@/lib/data/types";
import EventTicketCard from "./EventTicketCard";
import styles from "./EventTicketDialog.module.css";

type EventTicketDialogProps = {
  registration: EventRegistrationRow;
  /** Pass open + onClose when the dialog is launched by a separate control. */
  open?: boolean;
  onClose?: () => void;
};

export default function EventTicketDialog({
  registration,
  open,
  onClose,
}: EventTicketDialogProps) {
  const controlled = open !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlled ? open : internalOpen;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogSectionRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const closeActionRef = useRef<() => void>(() => {});

  onCloseRef.current = onClose;
  closeActionRef.current = () => {
    if (controlled) onCloseRef.current?.();
    else setInternalOpen(false);
  };

  useEffect(() => {
    if (!isOpen) {
      if (wasOpenRef.current && !controlled) triggerRef.current?.focus();
      wasOpenRef.current = false;
      return;
    }

    wasOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeActionRef.current();
        return;
      }

      if (event.key !== "Tab") return;
      const section = dialogSectionRef.current;
      if (!section) return;
      const focusable = section.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) {
        event.preventDefault();
        section.focus();
        return;
      }

      const first = focusable.item(0);
      const last = focusable.item(focusable.length - 1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, controlled]);

  function closeDialog() {
    closeActionRef.current();
  }

  function printTicket() {
    window.print();
  }

  return (
    <>
      {!controlled ? (
        <button
          ref={triggerRef}
          type="button"
          className={styles.openButton}
          onClick={() => setInternalOpen(true)}
          aria-haspopup="dialog"
        >
          View your e-ticket
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="M3.25 5.25A1.25 1.25 0 0 1 4.5 4h11A1.25 1.25 0 0 1 16.75 5.25v2.1a2.65 2.65 0 0 0 0 5.3v2.1A1.25 1.25 0 0 1 15.5 16h-11a1.25 1.25 0 0 1-1.25-1.25v-2.1a2.65 2.65 0 0 0 0-5.3z" />
            <path d="M8 5.5v1.25m0 2v1.5m0 2v1.5m0 1" />
          </svg>
        </button>
      ) : null}

      {isOpen ? (
        <div
          className={styles.backdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <section
            ref={dialogSectionRef}
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label="Event entry pass"
            tabIndex={-1}
          >
            <div className={styles.dialogContent}>
              <button
                ref={closeButtonRef}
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
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
