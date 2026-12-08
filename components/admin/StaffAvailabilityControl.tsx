"use client";

import { useEffect, useState } from "react";
import styles from "./StaffAvailabilityControl.module.css";

type Status = "available" | "busy" | "away";
const LABELS: Record<Status, string> = { available: "Available", busy: "Busy", away: "Away" };

export default function StaffAvailabilityControl() {
  const [status, setStatus] = useState<Status>("available");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/staff-presence", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (active && response.ok && (result.status === "available" || result.status === "busy" || result.status === "away")) setStatus(result.status);
        if (active && !response.ok) setError("Not saved");
      })
      .catch(() => { if (active) setError("Not saved"); });
    return () => { active = false; };
  }, []);

  const update = async (value: Status) => {
    setStatus(value);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/staff-presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: value }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save.");
    } catch {
      setError("Not saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <label className={styles.control}>
      <span className={styles.dot} data-status={status} />
      <span className={styles.label}>Status</span>
      <select value={status} onChange={(event) => void update(event.target.value as Status)} disabled={saving}>
        <option value="available">Available</option>
        <option value="busy">Busy</option>
        <option value="away">Away</option>
      </select>
      {error ? <small>{error}</small> : null}
    </label>
  );
}
