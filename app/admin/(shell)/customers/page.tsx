import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { listCustomers } from "@/lib/data/admin/customers";
import { listAdminBuildReviews } from "@/lib/data/customer/build-reviews";
import CustomersManager from "@/components/admin/customers/CustomersManager";
import CustomerBuildReviewsManager from "@/components/admin/customers/CustomerBuildReviewsManager";
import StaffAccountsManager, { type StaffAccountSummary } from "../staff-accounts/staff-accounts-manager";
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

/**
 * Customer accounts, build reviews, and staff accounts live together
 * under the Accounts workspace, using the same in-page tab navigation.
 */
export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const activeTab = tab === "reviews" ? "reviews" : tab === "staff" ? "staff" : "customers";

  const [customerResult, reviews, staffResult] = await Promise.all([
    activeTab === "customers"
      ? listCustomers()
      : Promise.resolve({ data: [], error: null }),
    activeTab === "reviews"
      ? listAdminBuildReviews()
      : Promise.resolve([]),
    activeTab === "staff"
      ? loadStaffAccounts()
      : Promise.resolve({ accounts: [], loadError: null }),
  ]);

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{activeTab === "staff" ? "Staff Accounts" : "Customers"}</h1>
      <p className={styles.pageDescription}>
        {activeTab === "staff"
          ? "Create staff sign-in accounts and manage access to the Store Staff workspace."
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
      </nav>

      {activeTab === "customers" ? (
        <CustomersManager
          initialCustomers={customerResult.data ?? []}
          error={customerResult.error ?? undefined}
        />
      ) : activeTab === "reviews" ? (
        <CustomerBuildReviewsManager initialReviews={reviews} />
      ) : (
        <StaffAccountsManager
          accounts={staffResult.accounts}
          loadError={staffResult.loadError}
        />
      )}
    </section>
  );
}
