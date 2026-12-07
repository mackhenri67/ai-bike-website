"use client";

import { useEffect, useState } from "react";
import styles from "./page.module.css";

type CheckInState =
  | { status: "checking"; message: string }
  | { status: "completed" | "already_completed"; message: string; completedAt: string | null }
  | { status: "error"; message: string };

function formatTime(value: string | null) {
  if (!value) return "Time not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time not available";
  return date.toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
}

export default function EventCheckInClient({ registrationCode }: { registrationCode: string }) {
  const [state, setState] = useState<CheckInState>({ status: "checking", message: "Verifying ticket and recording event completion…" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: "checking", message: "Verifying ticket and recording event completion…" });

    void (async () => {
      try {
        const response = await fetch(`/api/admin/event-check-in/${encodeURIComponent(registrationCode)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          cache: "no-store",
        });
        const payload = await response.json() as { status?: string; completedAt?: string | null; error?: string };
        if (!response.ok) throw new Error(payload.error || "Ticket verification failed.");
        if (!active) return;
        setState({
          status: payload.status === "already_completed" ? "already_completed" : "completed",
          completedAt: payload.completedAt ?? null,
          message: payload.status === "already_completed"
            ? "This ticket was already marked as completed. No duplicate check-in was recorded."
            : "The ticket was successfully verified and marked as completed.",
        });
      } catch (error) {
        if (!active) return;
        setState({ status: "error", message: error instanceof Error ? error.message : "Ticket verification failed. Please try again." });
      }
    })();

    return () => { active = false; };
  }, [registrationCode, attempt]);

  return (
    <section className={styles.checkInResult} aria-live="polite">
      <div className={`${styles.checkInIcon} ${state.status === "error" ? styles.checkInIconError : state.status === "checking" ? styles.checkInIconLoading : styles.checkInIconSuccess}`}>
        {state.status === "checking" ? <span className={styles.checkInSpinner} /> : state.status === "error" ? "!" : "✓"}
      </div>
      <h2>
        {state.status === "checking" ? "Checking ticket" :
          state.status === "error" ? "Ticket not completed" :
            state.status === "already_completed" ? "Already completed" : "Ticket completed"}
      </h2>
      <p>{state.message}</p>
      {state.status === "completed" || state.status === "already_completed" ? (
        <div className={styles.checkInTimestamp}>
          <span>Completion recorded</span>
          <strong>{formatTime(state.completedAt)}</strong>
        </div>
      ) : null}
      {state.status === "error" ? (
        <button type="button" className={styles.checkInRetry} onClick={() => setAttempt((value) => value + 1)}>Try again</button>
      ) : null}
    </section>
  );
}
