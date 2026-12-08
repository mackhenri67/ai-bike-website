import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { listCustomers } from "@/lib/data/admin/customers";
import { listAdminBuildReviews } from "@/lib/data/customer/build-reviews";
import CustomersManager from "@/components/admin/customers/CustomersManager";
import CustomerBuildReviewsManager from "@/components/admin/customers/CustomerBuildReviewsManager";
import StaffAccountsManager, { type StaffAccountSummary } from "../staff-accounts/staff-accounts-manager";
import StaffActivityManager, { type StaffActivityEntry } from "./staff-activity-manager";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Accounts | LnR Cycle Center",
};

export const dynamic = "force-dynamic";

async function loadStaffAccounts(): Promise<{
  accounts: StaffAccountSummary[];
  loadError: string | null;
}> {
  await requireAdmin();
  const admin = getAdminClient();

  if (!admin) {
    return {
      accounts: [],
      loadError: "Staff account management is unavailable. Check the Supabase service-role configuration.",
    };
  }

  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) {
    return {
      accounts: [],
      loadError: "Staff accounts could not be loaded. Please refresh the page.",
    };
  }

  const accounts = (data.users ?? [])
    .filter((user) => user.app_metadata?.role === "staff")
    .map((user) => ({
      id: user.id,
      name: String(user.user_metadata?.staff_display_name ?? user.user_metadata?.full_name ?? "Store Staff"),
      email: user.email ?? "No email",
      createdAt: user.created_at,
      active: user.app_metadata?.staff_disabled !== true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { accounts, loadError: null };
}

async function loadStaffActivity(): Promise<{
  entries: StaffActivityEntry[];
  loadError: string | null;
}> {
  await requireAdmin();
  const admin = getAdminClient();
  if (!admin) {
    return {
      entries: [],
      loadError: "Staff activity is unavailable. Check the Supabase service-role configuration.",
    };
  }

  const { data, error } = await admin
    .from("admin_staff_activity")
    .select("id,actor_id,actor_name,actor_email,action,description,entity_type,entity_id,entity_label,created_at")
    .order("created_at", { ascending: false })
    .limit(250);

  if (error) {
    console.error("[staff-activity] Could not load activity history:", error.message);
    return {
      entries: [],
      loadError: "The activity log is not set up yet. Apply supabase/migrations/0048_staff_activity_log.sql in the Supabase SQL Editor, then refresh this page.",
    };
  }

  return { entries: (data ?? []) as StaffActivityEntry[], loadError: null };
}

/**
 * Customer accounts, build reviews, staff accounts, and staff activity share
 * the Accounts workspace and its in-page tab navigation.
 */
export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const activeTab = tab === "reviews"
    ? "reviews"
    : tab === "staff"
      ? "staff"
      : tab === "activity"
        ? "activity"
        : "customers";

  const [customerResult, reviews, staffResult, activityResult] = await Promise.all([
    activeTab === "customers"
      ? listCustomers()
      : Promise.resolve({ data: [], error: null }),
    activeTab === "reviews"
      ? listAdminBuildReviews()
      : Promise.resolve([]),
    activeTab === "staff"
      ? loadStaffAccounts()
      : Promise.resolve({ accounts: [], loadError: null }),
    activeTab === "activity"
      ? loadStaffActivity()
      : Promise.resolve({ entries: [], loadError: null }),
  ]);

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{activeTab === "staff" ? "Staff Accounts" : activeTab === "activity" ? "Staff Activity" : "Customers"}</h1>
      <p className={styles.pageDescription}>
        {activeTab === "staff"
          ? "Create staff sign-in accounts and manage access to the Store Staff workspace."
          : activeTab === "activity"
            ? "Monitor staff page visits and completed actions across the admin workspace."
            : "Manage customer accounts and review customer-submitted custom builds."}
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
          href="/admin/customers?tab=reviews"
          className={activeTab === "reviews" ? styles.activeTab : styles.tab}
          aria-current={activeTab === "reviews" ? "page" : undefined}
        >
          Build Reviews
        </Link>
        <Link
          href="/admin/customers?tab=staff"
          className={activeTab === "staff" ? styles.activeTab : styles.tab}
          aria-current={activeTab === "staff" ? "page" : undefined}
        >
          Staff Accounts
        </Link>
        <Link
          href="/admin/customers?tab=activity"
          className={activeTab === "activity" ? styles.activeTab : styles.tab}
          aria-current={activeTab === "activity" ? "page" : undefined}
        >
          Staff Activity
        </Link>
      </nav>

      {activeTab === "customers" ? (
        <CustomersManager
          initialCustomers={customerResult.data ?? []}
          error={customerResult.error ?? undefined}
        />
      ) : activeTab === "reviews" ? (
        <CustomerBuildReviewsManager initialReviews={reviews} />
      ) : activeTab === "staff" ? (
        <StaffAccountsManager
          accounts={staffResult.accounts}
          loadError={staffResult.loadError}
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
