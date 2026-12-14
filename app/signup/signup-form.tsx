"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useActionState } from "react";
import { customerSignUp, type SignUpState } from "./actions";
import styles from "@/app/customer-auth.module.css";

const INITIAL: SignUpState = {
  error: null,
  needsEmailConfirmation: false,
  message: null,
};

type SignUpFormProps = {
  /** Sanitized in-app path to continue to after signing up. */
  next: string;
};

/** Account creation collects account details only. Delivery addresses are added at checkout. */
export default function SignUpForm({ next }: SignUpFormProps) {
  const [state, formAction, isSubmitting] = useActionState(customerSignUp, INITIAL);
  const [agreed, setAgreed] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [accountNoticeDismissed, setAccountNoticeDismissed] = useState(false);

  useEffect(() => {
    if (state.accountType) setAccountNoticeDismissed(false);
  }, [state]);


  if (state.needsEmailConfirmation) {
    return (
      <div className={styles.confirmPanel}>
        <div className={styles.confirmIcon}>✓</div>
        <h2 className={styles.confirmTitle}>Almost done!</h2>
        <p className={styles.confirmText}>{state.message}</p>
        <a
          href={`/login?next=${encodeURIComponent(next)}`}
          className={styles.button}
          style={{ textDecoration: "none" }}
        >
          Go to Sign In
        </a>
      </div>
    );
  }

  return (
    <>
    <form action={formAction} noValidate className={styles.form}>
      <input type="hidden" name="next" value={next} />

      {/* Step 1 — account details */}
      <div className={styles.stepPanel}>
        <div className={styles.field}>
          <label htmlFor="full_name" className={styles.label}>
            Full Name:
          </label>
          <input
            id="full_name"
            name="full_name"
            type="text"
            autoComplete="name"
            placeholder="Juan Dela Cruz"
            required
            className={styles.input}
            autoFocus
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="email" className={styles.label}>
            Email Address:
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            className={styles.input}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="password" className={styles.label}>
            Password:
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            required
            minLength={8}
            className={styles.input}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="phone" className={styles.label}>
            Phone Number (optional):
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="0917 000 0000"
            className={styles.input}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </div>

        <label className={styles.agreement}>
          <input type="checkbox" name="accept_terms" value="yes" required
            checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
          <span>I agree to the <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms and Conditions</Link> and acknowledge the <Link href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.</span>
        </label>

        {state.error ? (
          <p role="alert" className={styles.error}>
            {state.error}
          </p>
        ) : null}

        <button
          type="submit"
          className={styles.button}
          disabled={isSubmitting || !agreed}
        >
          {isSubmitting ? "Creating account…" : "Create Account"}
        </button>
      </div>

    </form>
    {state.accountType && !accountNoticeDismissed ? (
      <div className={styles.accountModalBackdrop} role="presentation">
        <section
          className={styles.accountModal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="signup-account-modal-title"
          aria-describedby="signup-account-modal-description"
        >
          <div className={styles.accountModalIcon} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M12 3.5 19 6v5.2c0 4.5-2.9 7.8-7 9.3-4.1-1.5-7-4.8-7-9.3V6l7-2.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
              <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <h2 className={styles.accountModalTitle} id="signup-account-modal-title">
            {state.accountDisabled
              ? "This staff account is disabled"
              : `This email belongs to ${state.accountType === "administrator" ? "an administrator" : "a staff"} account`}
          </h2>
          <p className={styles.accountModalText} id="signup-account-modal-description">
            {state.accountDisabled
              ? "This staff account is currently disabled. Please contact an administrator to restore access, or use a different email for a customer account."
              : `This email is already registered for the LNR Cycle Center ${state.accountType === "administrator" ? "administrator" : "staff"} workspace. Use the admin sign-in page to access it, or use a different email to create a customer account.`}
          </p>
          <div className={styles.accountModalActions}>
            {!state.accountDisabled ? (
              <a href="/admin/login" className={styles.accountModalPrimary}>
                Go to admin site
              </a>
            ) : null}
            <button
              type="button"
              className={styles.accountModalSecondary}
              onClick={() => {
                setAccountNoticeDismissed(true);
                const emailInput = document.getElementById("email") as HTMLInputElement | null;
                emailInput?.focus();
              }}
            >
              Use a different email
            </button>
          </div>
        </section>
      </div>
    ) : null}
    </>
  );
}
