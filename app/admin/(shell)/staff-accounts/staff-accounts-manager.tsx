"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createStaffAccountAction,
  toggleStaffAccountStatusAction,
  type StaffCreateState,
} from "./actions";
import styles from "./staff-accounts-manager.module.css";

export type StaffAccountSummary = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  active: boolean;
};

const INITIAL_STATE: StaffCreateState = { error: null, success: null };

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
}

export default function StaffAccountsManager({
  accounts,
  loadError,
}: {
  accounts: StaffAccountSummary[];
  loadError: string | null;
}) {
  const router = useRouter();
  const [state, formAction, isCreating] = useActionState(createStaffAccountAction, INITIAL_STATE);
  const [isPending, startTransition] = useTransition();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  function toggleAccount(account: StaffAccountSummary) {
    const nextActive = !account.active;
    const confirmed = window.confirm(
      nextActive
        ? `Reactivate ${account.name}'s staff access?`
        : `Deactivate ${account.name}'s staff access? They will no longer be able to sign in to the staff workspace.`
    );
    if (!confirmed) return;

    setStatusError(null);
    setPendingId(account.id);
    startTransition(async () => {
      const result = await toggleStaffAccountStatusAction(account.id, nextActive);
      setPendingId(null);
      if (result.error) {
        setStatusError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className={styles.grid}>
      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <div>
            <h2>Create staff account</h2>
            <p>Set up a login for a store staff member.</p>
          </div>
          <span className={styles.step}>NEW</span>
        </div>

        <form action={formAction} className={styles.form}>
          <label className={styles.field}>
            <span>Staff full name</span>
            <input name="full_name" type="text" autoComplete="name" placeholder="e.g. Juan Dela Cruz" maxLength={80} required />
          </label>
          <label className={styles.field}>
            <span>Email address</span>
            <input name="email" type="email" autoComplete="email" placeholder="staff@example.com" maxLength={254} required />
          </label>
          <label className={styles.field}>
            <span>Temporary password</span>
            <input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} placeholder="At least 10 characters" required />
          </label>
          {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
          {state.success ? <p className={styles.success} role="status">{state.success} Share the temporary password privately and ask the staff member to change it after signing in.</p> : null}
          <button className={styles.createButton} type="submit" disabled={isCreating}>
            {isCreating ? "Creating account…" : "Create Staff Account"}
          </button>
        </form>
        <p className={styles.note}>
          Staff sign in at the existing Admin Login page. Their account receives the Store Staff role automatically; it does not create a customer account.
        </p>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <div>
            <h2>Staff access</h2>
            <p>Review accounts and enable or suspend staff access.</p>
          </div>
          <span className={styles.total}>{accounts.length}</span>
        </div>

        {loadError ? <p className={styles.error} role="alert">{loadError}</p> : null}
        {statusError ? <p className={styles.error} role="alert">{statusError}</p> : null}

        {!loadError && accounts.length === 0 ? (
          <div className={styles.empty}>
            <strong>No staff accounts yet</strong>
            <span>Create the first staff account using the form.</span>
          </div>
        ) : null}

        {accounts.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Staff member</th><th>Created</th><th>Status</th><th>Access</th></tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id}>
                    <td>
                      <strong>{account.name}</strong>
                      <span>{account.email}</span>
                    </td>
                    <td>{formatDate(account.createdAt)}</td>
                    <td><span className={account.active ? styles.active : styles.inactive}>{account.active ? "Active" : "Disabled"}</span></td>
                    <td>
                      <button
                        type="button"
                        className={account.active ? styles.disableButton : styles.enableButton}
                        disabled={isPending && pendingId === account.id}
                        onClick={() => toggleAccount(account)}
                      >
                        {isPending && pendingId === account.id ? "Saving…" : account.active ? "Disable" : "Reactivate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
