import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import StaffAccountsManager, { type StaffAccountSummary } from "./staff-accounts-manager";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff Accounts | LNR Cycle Center" };

export default async function StaffAccountsPage() {
  await requireAdmin();
  const admin = getAdminClient();

  let accounts: StaffAccountSummary[] = [];
  let loadError: string | null = null;

  if (!admin) {
    loadError = "Staff account management is unavailable. Check the Supabase service-role configuration.";
  } else {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) {
      loadError = "Staff accounts could not be loaded. Please refresh the page.";
    } else {
      accounts = (data.users ?? [])
        .filter((user) => user.app_metadata?.role === "staff")
        .map((user) => ({
          id: user.id,
          name: String(user.user_metadata?.staff_display_name ?? user.user_metadata?.full_name ?? "Store Staff"),
          email: user.email ?? "No email",
          createdAt: user.created_at,
          active: user.app_metadata?.staff_disabled !== true,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>TEAM ACCESS</p>
          <h1 className={styles.title}>Staff Accounts</h1>
          <p className={styles.description}>
            Create staff sign-in accounts and control access to the limited Store Staff workspace.
          </p>
        </div>
        <span className={styles.count}>{accounts.length} staff account{accounts.length === 1 ? "" : "s"}</span>
      </header>
      <StaffAccountsManager accounts={accounts} loadError={loadError} />
    </section>
  );
}
