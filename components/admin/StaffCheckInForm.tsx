"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "./StaffCheckInForm.module.css";

export default function StaffCheckInForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = code.trim();
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(cleaned)) {
      setError("Enter a valid event registration code.");
      return;
    }
    setError(null);
    router.push(`/admin/event-check-in/${encodeURIComponent(cleaned)}`);
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label htmlFor="staff-registration-code">Registration code</label>
      <div className={styles.row}>
        <input
          id="staff-registration-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="EVR-2026-…"
          maxLength={80}
          autoComplete="off"
        />
        <button type="submit">Open check-in</button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </form>
  );
}
