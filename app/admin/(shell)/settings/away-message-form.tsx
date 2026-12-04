"use client";

import { useActionState } from "react";
import type { ChatAwaySettings } from "@/lib/data/admin/chat-away";
import { saveChatAwaySettings } from "./away-message-actions";
import styles from "./page.module.css";

export default function AwayMessageForm({
  initialSettings,
  loadError,
}: {
  initialSettings: ChatAwaySettings;
  loadError: string | null;
}) {
  const [state, formAction, saving] = useActionState(saveChatAwaySettings, {
    saved: false,
    error: null,
  });

  return (
    <section className={styles.card}>
      <h2 className={styles.sectionTitle}>Customer chat away message</h2>
      <p className={styles.hint}>
        Automatically reply when a customer sends a chat message during your scheduled away hours.
        The schedule uses Philippine time (Asia/Manila), supports overnight hours, and sends once
        per customer conversation during each scheduled away window.
      </p>

      {loadError ? <p className={styles.banner} role="alert">{loadError}</p> : null}
      {state.error ? <p className={styles.banner} role="alert">{state.error}</p> : null}
      {state.saved ? <p className={styles.success} role="status">Away message settings saved.</p> : null}

      <form action={formAction}>
        <div className={styles.awayToggle}>
          <label className={styles.awayToggleLabel} htmlFor="away-enabled">
            <span>
              <strong>Enable automatic away replies</strong>
              <small>Customers will receive this message when they contact the shop during the scheduled hours.</small>
            </span>
            <input
              id="away-enabled"
              type="checkbox"
              name="enabled"
              defaultChecked={initialSettings.enabled}
              disabled={saving}
            />
          </label>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="away-message">Away message</label>
          <textarea
            id="away-message"
            name="message"
            className={styles.textarea}
            rows={4}
            maxLength={1000}
            defaultValue={initialSettings.message}
            placeholder="Thanks for contacting LNR Cycle Center. We are currently away..."
            disabled={saving}
          />
          <p className={styles.hint}>Up to 1000 characters. Customers see this as a reply from LNR Cycle Center.</p>
        </div>

        <div className={styles.awaySchedule}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="away-start-time">Start time</label>
            <input
              id="away-start-time"
              name="start_time"
              type="time"
              className={styles.input}
              defaultValue={initialSettings.startTime}
              required
              disabled={saving}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="away-end-time">End time</label>
            <input
              id="away-end-time"
              name="end_time"
              type="time"
              className={styles.input}
              defaultValue={initialSettings.endTime}
              required
              disabled={saving}
            />
          </div>
        </div>

        <p className={styles.awayWindowNote}>
          The start time is included; the end time is not. For example, 6:00 PM to 8:00 AM covers
          the evening and overnight period.
        </p>

        <button type="submit" className={styles.saveButton} disabled={saving}>
          {saving ? "Saving…" : "Save away message"}
        </button>
      </form>
    </section>
  );
}
