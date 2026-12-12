"use client";

import { Fragment, useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createStaffAccountAction,
  deleteStaffAccountAction,
  toggleStaffAccountStatusAction,
  type StaffCreateState,
} from "./actions";
import styles from "./staff-accounts-manager.module.css";

export type StaffAccountActivity = {
  id: string;
  actor_id: string | null;
  action: string;
  description: string;
  entity_type: string | null;
  entity_label: string | null;
  created_at: string;
};

export type StaffAccountSummary = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  active: boolean;
  recentActivity: StaffAccountActivity[];
};

const INITIAL_STATE: StaffCreateState = { error: null, success: null };
const ACTION_LABELS: Record<string, string> = {
  page_view: "Page visit",
  order_status_changed: "Order status changed",
  order_fulfillment_stage_changed: "Fulfillment updated",
  gcash_payment_approved: "GCash payment approved",
  gcash_payment_rejected: "GCash payment rejected",
  registration_payment_approved: "Registration payment approved",
  registration_payment_rejected: "Registration payment rejected",
  registration_status_changed: "Registration status changed",
  event_status_changed: "Event status changed",
  event_announcement_published: "Announcement published",
  event_ticket_checked_in: "Ticket checked in",
  message_sent: "Message sent",
  store_sale_recorded: "Store sale recorded",
  return_reviewed: "Return reviewed",
  return_completion_recorded: "Return completion recorded",
  build_review_removed: "Build review removed",
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-PH", {
    month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila"
  });
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-PH", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila"
  });
}

export default function StaffAccountsManager({
  accounts,
  loadError,
  activityLoadError,
}: {
  accounts: StaffAccountSummary[];
  loadError: string | null;
  activityLoadError: string | null;
}) {
  const router = useRouter();
  const [state, formAction, isCreating] = useActionState(createStaffAccountAction, INITIAL_STATE);
  const [isPending, startTransition] = useTransition();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState<StaffAccountSummary | null>(null);
  const [accessStatusAccount, setAccessStatusAccount] = useState<StaffAccountSummary | null>(null);

  useEffect(() => {
    if (state.success) {
      setCreateModalOpen(false);
      router.refresh();
    }
  }, [state, router]);

  useEffect(() => {
    if (!createModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isCreating) setCreateModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createModalOpen, isCreating]);

  function toggleAccount(account: StaffAccountSummary) {
    setStatusError(null);
    setAccessStatusAccount(account);
  }

  function confirmAccessStatusChange() {
    if (!accessStatusAccount) return;
    const account = accessStatusAccount;
    const nextActive = !account.active;
    setStatusError(null);
    setPendingId(account.id);
    startTransition(async () => {
      const result = await toggleStaffAccountStatusAction(account.id, nextActive);
      setPendingId(null);
      if (result.error) {
        setStatusError(result.error);
        return;
      }
      setAccessStatusAccount(null);
      router.refresh();
    });
  }

  function confirmDeleteAccount() {
    if (!deletingAccount) return;
    const account = deletingAccount;
    setStatusError(null);
    setPendingId(account.id);
    startTransition(async () => {
      const result = await deleteStaffAccountAction(account.id);
      setPendingId(null);
      if (result.error) {
        setStatusError(result.error);
        return;
      }
      setDeletingAccount(null);
      router.refresh();
    });
  }

  useEffect(() => {
    if (!accessStatusAccount && !deletingAccount) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isPending) {
        setAccessStatusAccount(null);
        setDeletingAccount(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [accessStatusAccount, deletingAccount, isPending]);

  return (
    <div className={styles.grid}>
      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <div>
            <h2>Staff access</h2>
            <p>Review staff accounts, manage access, and expand an account to inspect its recent activity.</p>
          </div>
          <div className={styles.headingActions}>
            <span className={styles.total}>{accounts.length} staff</span>
            <button type="button" className={styles.openCreateButton} onClick={() => setCreateModalOpen(true)}>
              <span aria-hidden="true">+</span>
              Create Staff Account
            </button>
          </div>
        </div>

        {state.success ? <p className={styles.successNotice} role="status">{state.success}</p> : null}
        {loadError ? <p className={styles.error} role="alert">{loadError}</p> : null}
        {statusError && !accessStatusAccount && !deletingAccount ? <p className={styles.error} role="alert">{statusError}</p> : null}

        {!loadError && accounts.length === 0 ? (
          <div className={styles.empty}>
            <strong>No staff accounts yet</strong>
            <span>Use the Create Staff Account button to add the first staff member.</span>
          </div>
        ) : null}

        {accounts.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Staff member</th><th>Created</th><th>Access status</th><th>Activity</th><th>Access</th></tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <Fragment key={account.id}>
                    <tr>
                      <td><strong>{account.name}</strong><span>{account.email}</span></td>
                      <td>{formatDate(account.createdAt)}</td>
                      <td><span className={account.active ? styles.active : styles.inactive}>{account.active ? "Active" : "Disabled"}</span></td>
                      <td>
                        <button
                          type="button"
                          className={styles.activitySummary}
                          aria-expanded={expandedActivityId === account.id}
                          onClick={() => setExpandedActivityId((current) => current === account.id ? null : account.id)}
                        >
                          <span>{expandedActivityId === account.id ? "Hide activity" : "View activity"}</span>
                          <span className={styles.activityCount}>{account.recentActivity.length}</span>
                          <span className={styles.activityChevron} aria-hidden="true" />
                        </button>
                      </td>
                      <td>
                        <div className={styles.accessActions}>
                          <button
                            type="button"
                            className={account.active ? styles.disableButton : styles.enableButton}
                            disabled={isPending}
                            onClick={() => toggleAccount(account)}
                          >
                            {isPending && pendingId === account.id ? "Saving…" : account.active ? "Disable" : "Reactivate"}
                          </button>
                          <button
                            type="button"
                            className={styles.deleteIconButton}
                            disabled={isPending}
                            onClick={() => setDeletingAccount(account)}
                            aria-label={`Delete ${account.name}'s staff account`}
                            title="Delete staff account"
                          >
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M3 6h18" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              <path d="M10 11v6M14 11v6" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expandedActivityId === account.id ? (
                      <tr className={styles.expandedActivityRow}>
                        <td colSpan={5}>
                          <div className={styles.expandedActivity}>
                            <div className={styles.activityPopoverHeading}>
                              <strong>{account.name}</strong><span>Recent account activity</span>
                            </div>
                            {activityLoadError ? (
                              <p className={styles.activityEmpty}>{activityLoadError}</p>
                            ) : account.recentActivity.length === 0 ? (
                              <p className={styles.activityEmpty}>No recorded activity for this account yet.</p>
                            ) : (
                              <ul className={styles.activityList}>
                                {account.recentActivity.map((entry) => (
                                  <li key={entry.id}>
                                    <div>
                                      <strong>{ACTION_LABELS[entry.action] ?? entry.action.replaceAll("_", " ")}</strong>
                                      <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
                                    </div>
                                    <p>{entry.description}</p>
                                    {entry.entity_label ? <span className={styles.activityEntity}>{entry.entity_label}</span> : null}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {!activityLoadError && account.recentActivity.length > 0 ? (
                              <a className={styles.allActivityLink} href="/admin/customers?tab=account-activity">View all account activity</a>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {accessStatusAccount ? (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isPending) setAccessStatusAccount(null);
          }}
        >
          <section
            className={`${styles.confirmModal} ${accessStatusAccount.active ? styles.confirmDisable : styles.confirmReactivate}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-access-title"
            aria-describedby="staff-access-description"
          >
            <header className={styles.confirmHeader}>
              <div className={styles.confirmIcon} aria-hidden="true">
                {accessStatusAccount.active ? (
                  <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3 5 6v5c0 4.6 2.8 8 7 10 4.2-2 7-5.4 7-10V6l-7-3Z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="10" cy="7" r="4" />
                    <path d="m17 11 2 2 4-4" />
                  </svg>
                )}
              </div>
              <div className={styles.confirmTitleGroup}>
                <span className={styles.confirmEyebrow}>STAFF ACCOUNT</span>
                <h2 id="staff-access-title">
                  {accessStatusAccount.active ? "Disable staff access?" : "Reactivate staff access?"}
                </h2>
                <p id="staff-access-description">
                  {accessStatusAccount.active
                    ? "This staff member will no longer be able to enter the LNR staff workspace."
                    : "Restore this staff member’s ability to sign in to the LNR staff workspace."}
                </p>
              </div>
              <button
                type="button"
                className={styles.confirmClose}
                onClick={() => setAccessStatusAccount(null)}
                disabled={isPending}
                aria-label="Close confirmation"
              >×</button>
            </header>

            <div className={styles.confirmAccount}>
              <span className={styles.confirmAvatar} aria-hidden="true">
                {accessStatusAccount.name.split(/\\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase()}
              </span>
              <span className={styles.confirmAccountDetails}>
                <strong>{accessStatusAccount.name}</strong>
                <span>{accessStatusAccount.email}</span>
              </span>
              <span className={accessStatusAccount.active ? styles.confirmActiveStatus : styles.confirmDisabledStatus}>
                {accessStatusAccount.active ? "Active" : "Disabled"}
              </span>
            </div>

            <div className={styles.confirmInfo}>
              <span className={styles.confirmInfoMark} aria-hidden="true">i</span>
              <p>
                {accessStatusAccount.active
                  ? "Their account and activity history will be kept. You can restore access at any time."
                  : "Their existing account and activity history will remain unchanged."}
              </p>
            </div>

            {statusError ? <p className={styles.confirmError} role="alert">{statusError}</p> : null}

            <footer className={styles.confirmFooter}>
              <button
                type="button"
                className={styles.confirmCancel}
                onClick={() => setAccessStatusAccount(null)}
                disabled={isPending}
                autoFocus
              >Cancel</button>
              <button
                type="button"
                className={accessStatusAccount.active ? styles.confirmDangerAction : styles.confirmSuccessAction}
                onClick={confirmAccessStatusChange}
                disabled={isPending}
              >
                {isPending
                  ? "Saving…"
                  : accessStatusAccount.active ? "Disable access" : "Reactivate access"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {deletingAccount ? (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isPending) setDeletingAccount(null);
          }}
        >
          <section
            className={`${styles.confirmModal} ${styles.confirmDelete}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-staff-title"
            aria-describedby="delete-staff-description"
          >
            <header className={styles.confirmHeader}>
              <div className={styles.confirmIcon} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  <path d="M10 11v6M14 11v6" />
                </svg>
              </div>
              <div className={styles.confirmTitleGroup}>
                <span className={styles.confirmEyebrow}>PERMANENT ACTION</span>
                <h2 id="delete-staff-title">Delete staff account?</h2>
                <p id="delete-staff-description">
                  This permanently removes the staff login. This action cannot be undone.
                </p>
              </div>
              <button
                type="button"
                className={styles.confirmClose}
                onClick={() => setDeletingAccount(null)}
                disabled={isPending}
                aria-label="Close confirmation"
              >×</button>
            </header>

            <div className={styles.confirmAccount}>
              <span className={styles.confirmAvatar} aria-hidden="true">
                {deletingAccount.name.split(/\\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase()}
              </span>
              <span className={styles.confirmAccountDetails}>
                <strong>{deletingAccount.name}</strong>
                <span>{deletingAccount.email}</span>
              </span>
              <span className={styles.confirmDeleteStatus}>Staff</span>
            </div>

            <div className={styles.confirmDeleteWarning}>
              <span className={styles.confirmWarningMark} aria-hidden="true">!</span>
              <p>The staff member will lose access immediately. You will not be able to restore this login.</p>
            </div>

            {statusError ? <p className={styles.confirmError} role="alert">{statusError}</p> : null}

            <footer className={styles.confirmFooter}>
              <button
                type="button"
                className={styles.confirmCancel}
                onClick={() => setDeletingAccount(null)}
                disabled={isPending}
                autoFocus
              >Keep account</button>
              <button
                type="button"
                className={styles.confirmDangerAction}
                onClick={confirmDeleteAccount}
                disabled={isPending}
              >
                {isPending ? "Deleting…" : "Delete permanently"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {createModalOpen ? (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreating) setCreateModalOpen(false);
          }}
        >
          <section className={styles.createModal} role="dialog" aria-modal="true" aria-labelledby="create-staff-title">
            <header className={styles.modalHeader}>
              <div>
                <span className={styles.modalEyebrow}>TEAM ACCESS</span>
                <h2 id="create-staff-title">Create staff account</h2>
                <p>Set up a separate staff login for the LNR admin workspace.</p>
              </div>
              <button type="button" className={styles.modalClose} onClick={() => setCreateModalOpen(false)} disabled={isCreating} aria-label="Close create staff account window">×</button>
            </header>
            <form action={formAction} className={styles.form}>
              <label className={styles.field}>
                <span>Staff full name</span>
                <input name="full_name" type="text" autoComplete="name" placeholder="e.g. Juan Dela Cruz" maxLength={80} required autoFocus disabled={isCreating} />
              </label>
              <label className={styles.field}>
                <span>Email address</span>
                <input name="email" type="email" autoComplete="email" placeholder="staff@example.com" maxLength={254} required disabled={isCreating} />
              </label>
              <label className={styles.field}>
                <span>Temporary password</span>
                <input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} placeholder="At least 10 characters" required disabled={isCreating} />
                <small>Use at least 10 characters. Share this password privately with the staff member.</small>
              </label>
              {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
              <div className={styles.modalActions}>
                <button type="button" className={styles.cancelCreateButton} onClick={() => setCreateModalOpen(false)} disabled={isCreating}>Cancel</button>
                <button className={styles.createButton} type="submit" disabled={isCreating}>{isCreating ? "Creating account…" : "Create Staff Account"}</button>
              </div>
            </form>
            <p className={styles.modalNote}>Staff accounts use the existing Admin Login page and receive the Store Staff role automatically. They do not create customer accounts.</p>
          </section>
        </div>
      ) : null}
    </div>
  );
}
