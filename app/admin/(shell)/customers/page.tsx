import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { listCustomers } from "@/lib/data/admin/customers";
import CustomersManager from "@/components/admin/customers/CustomersManager";
import StaffAccountsManager, { type StaffAccountSummary, type StaffAccountActivity } from "../staff-accounts/staff-accounts-manager";
import StaffActivityManager, { type StaffActivityEntry } from "./staff-activity-manager";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Accounts | LnR Cycle Center",
};

export const dynamic = "force-dynamic";

async function loadStaffAccounts(): Promise<{
  accounts: StaffAccountSummary[];
  loadError: string | null;
  activityLoadError: string | null;
}> {
  await requireAdmin();
  const admin = getAdminClient();

  if (!admin) {
    return {
      accounts: [],
      loadError: "Staff account management is unavailable. Check the Supabase service-role configuration.",
      activityLoadError: null,
    };
  }

  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) {
    return {
      accounts: [],
      loadError: "Staff accounts could not be loaded. Please refresh the page.",
      activityLoadError: null,
    };
  }

  const accounts: StaffAccountSummary[] = (data.users ?? [])
    .filter((user) => user.app_metadata?.role === "staff")
    .map((user) => ({
      id: user.id,
      name: String(user.user_metadata?.staff_display_name ?? user.user_metadata?.full_name ?? "Store Staff"),
      email: user.email ?? "No email",
      createdAt: user.created_at,
      active: user.app_metadata?.staff_disabled !== true,
      recentActivity: [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (accounts.length === 0) {
    return { accounts, loadError: null, activityLoadError: null };
  }

  const { data: activity, error: activityError } = await admin
    .from("admin_staff_activity")
    .select("id,actor_id,action,description,entity_type,entity_label,created_at")
    .in("actor_id", accounts.map((account) => account.id))
    .order("created_at", { ascending: false })
    .limit(1000);

  if (activityError) {
    console.error("[staff-activity] Could not load per-account activity:", activityError.message);
    return {
      accounts,
      loadError: null,
      activityLoadError: "Account activity is not available yet. Apply supabase/migrations/0048_staff_activity_log.sql in the Supabase SQL Editor.",
    };
  }

  const activityByAccount = new Map<string, StaffAccountActivity[]>();
  for (const entry of (activity ?? []) as StaffAccountActivity[]) {
    if (!entry.actor_id) continue;
    const current = activityByAccount.get(entry.actor_id) ?? [];
    if (current.length < 8) current.push(entry);
    activityByAccount.set(entry.actor_id, current);
  }

  for (const account of accounts) {
    account.recentActivity = activityByAccount.get(account.id) ?? [];
  }

  return { accounts, loadError: null, activityLoadError: null };
}

async function loadAccountActivity(): Promise<{
  entries: StaffActivityEntry[];
  loadError: string | null;
}> {
  await requireAdmin();
  const admin = getAdminClient();
  if (!admin) {
    return {
      entries: [],
      loadError: "Account activity is unavailable. Check the Supabase service-role configuration.",
    };
  }

  const { data, error } = await admin
    .from("admin_staff_activity")
    .select("id,actor_id,actor_name,actor_email,action,description,entity_type,entity_id,entity_label,created_at")
    .order("created_at", { ascending: false })
    .limit(250);

  if (error) {
    console.error("[account-activity] Could not load activity history:", error.message);
    return {
      entries: [],
      loadError: "The account activity log is not set up yet. Apply supabase/migrations/0048_staff_activity_log.sql in the Supabase SQL Editor, then refresh this page.",
    };
  }

  return { entries: (data ?? []) as StaffActivityEntry[], loadError: null };
}

/**
 * Customer accounts, staff accounts, and account activity share the Accounts
 * workspace.
 */
export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  if (tab === "reviews") redirect("/admin/messages?view=build-reviews");
  const activeTab = tab === "staff"
    ? "staff"
    : tab === "account-activity" || tab === "activity"
      ? "accountActivity"
      : "customers";

  const [customerResult, staffResult, activityResult] = await Promise.all([
    activeTab === "customers"
      ? listCustomers()
      : Promise.resolve({ data: [], error: null }),
    activeTab === "staff"
      ? loadStaffAccounts()
      : Promise.resolve({ accounts: [], loadError: null, activityLoadError: null }),
    activeTab === "accountActivity"
      ? loadAccountActivity()
      : Promise.resolve({ entries: [], loadError: null }),
  ]);

  const customerRows = customerResult.data ?? [];
  const staffRows = staffResult.accounts;
  const activityRows = activityResult.entries;
  const overview = activeTab === "customers"
    ? [
        { label: "Customer accounts", value: customerRows.length, note: "Registered store customers" },
        { label: "Active accounts", value: customerRows.filter((account) => account.status === "active").length, note: "Currently active" },
        { label: "Inactive accounts", value: customerRows.filter((account) => account.status !== "active").length, note: "Not currently active" },
      ]
    : activeTab === "staff"
      ? [
          { label: "Staff accounts", value: staffRows.length, note: "Authorized store staff" },
          { label: "Active access", value: staffRows.filter((account) => account.active).length, note: "Can enter the staff workspace" },
          { label: "Disabled access", value: staffRows.filter((account) => !account.active).length, note: "Access currently disabled" },
        ]
      : [
          { label: "Recent records", value: activityRows.length, note: "Latest activity entries" },
          { label: "Staff tracked", value: new Set(activityRows.map((entry) => entry.actor_id ?? entry.actor_email ?? entry.actor_name)).size, note: "Distinct staff accounts" },
          { label: "Activity window", value: "250", note: "Maximum recent records loaded" },
        ];

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{activeTab === "staff" ? "Staff Accounts" : activeTab === "accountActivity" ? "Account Activity" : "Accounts"}</h1>
      <p className={styles.pageDescription}>
        {activeTab === "staff"
          ? "Create staff sign-in accounts and manage access to the Store Staff workspace."
          : activeTab === "accountActivity"
            ? "Monitor staff account page visits and completed actions across the admin workspace."
            : "Manage customer and staff accounts, and review account activity."}
      </p>

      <nav className={styles.tabs} aria-label="Account management sections">
        <Link
          href="/admin/customers"
          className={activeTab === "customers" ? styles.activeTab : styles.tab}
          aria-current={activeTab === "customers" ? "page" : undefined}
        >
          Customers
        </Link>
        <Link
          href="/admin/customers?tab=staff"
          className={activeTab === "staff" ? styles.activeTab : styles.tab}
          aria-current={activeTab === "staff" ? "page" : undefined}
        >
          Staff Accounts
        </Link>
        <Link
          href="/admin/customers?tab=account-activity"
          className={activeTab === "accountActivity" ? styles.activeTab : styles.tab}
          aria-current={activeTab === "accountActivity" ? "page" : undefined}
        >
          Account Activity
        </Link>
      </nav>

      <div className={styles.overview} aria-label="Account overview">
        {overview.map((item) => (
          <article className={styles.metricCard} key={item.label}>
            <span>{item.label}</span>
            <strong>{typeof item.value === "number" ? item.value.toLocaleString("en-PH") : item.value}</strong>
            <small>{item.note}</small>
          </article>
        ))}
      </div>

      {activeTab === "customers" ? (
        <CustomersManager
          initialCustomers={customerResult.data ?? []}
          error={customerResult.error ?? undefined}
        />
      ) : activeTab === "staff" ? (
        <StaffAccountsManager
          accounts={staffResult.accounts}
          loadError={staffResult.loadError}
          activityLoadError={staffResult.activityLoadError}
        />
      ) : (
        <StaffActivityManager
          entries={activityResult.entries}
          loadError={activityResult.loadError}
        />
      )}
    </section>
  );
}
