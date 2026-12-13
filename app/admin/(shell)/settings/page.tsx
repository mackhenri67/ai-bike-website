import type { Metadata } from "next";
import { getGcashSettings } from "@/lib/data/admin/gcash";
import { getShippingFee } from "@/lib/data/shipping";
import { ShippingFeeForm, AdminPasswordForm } from "./security-shipping-forms";
import SettingsForm from "./settings-form";
import AdminDisplayNameForm from "./admin-display-name-form";
import BannersManager from "@/components/admin/banners/BannersManager";
import { requireAdmin } from "@/lib/auth/guards";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Settings | LnR Cycle Center",
};

export default async function AdminSettingsPage() {
  const [result, shipping, adminUser] = await Promise.all([
    getGcashSettings(),
    getShippingFee(),
    requireAdmin(),
  ]);
  const metadata = adminUser.user_metadata as Record<string, unknown>;
  const initialDisplayName =
    typeof metadata.admin_display_name === "string" && metadata.admin_display_name.trim()
      ? metadata.admin_display_name.trim()
      : typeof metadata.full_name === "string" && metadata.full_name.trim()
        ? metadata.full_name.trim()
        : "Administrator";

  return (
    <main className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>STORE CONFIGURATION</p>
          <h1 className={styles.title}>Settings</h1>
          <p className={styles.subtitle}>
            Manage customer payments, delivery charges, storefront banners, and administrator access.
          </p>
        </div>
        <span className={styles.adminOnlyNote}>Administrator only</span>
      </header>

      <nav className={styles.settingsNav} aria-label="Settings sections">
        <a href="#settings-payments">Payments &amp; delivery <span aria-hidden="true">↓</span></a>
        <a href="#settings-storefront">Storefront <span aria-hidden="true">↓</span></a>
        <a href="#settings-account">Admin account <span aria-hidden="true">↓</span></a>
      </nav>

      <section className={styles.settingsSection} id="settings-payments">
        <div className={styles.sectionHeader}>
          <div>
            <h2>Payments &amp; delivery</h2>
            <p>Set the payment details customers use at checkout and the shipping fee applied to new orders.</p>
          </div>
        </div>
        <div className={styles.settingsGrid}>
          <SettingsForm
            initialQrCodeUrl={result.data?.qr_code_url ?? null}
            initialGcashNumber={result.data?.gcash_number ?? null}
            error={result.error ?? undefined}
          />
          <ShippingFeeForm shippingFee={shipping.data} shippingError={shipping.error} />
        </div>
      </section>

      <section className={styles.settingsSection} id="settings-storefront">
        <div className={styles.sectionHeader}>
          <div>
            <h2>Storefront appearance</h2>
            <p>Manage the promotional images displayed on the public homepage.</p>
          </div>
        </div>
        <BannersManager />
      </section>

      <section className={styles.settingsSection} id="settings-account">
        <div className={styles.sectionHeader}>
          <div>
            <h2>Administrator account</h2>
            <p>Update the name shown in the admin header and protect access to this workspace.</p>
          </div>
        </div>
        <div className={styles.settingsGrid}>
          <AdminDisplayNameForm initialDisplayName={initialDisplayName} />
          <AdminPasswordForm />
        </div>
      </section>
    </main>
  );
}
