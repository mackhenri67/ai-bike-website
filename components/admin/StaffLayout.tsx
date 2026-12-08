import type { ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import Image from "next/image";
import Link from "next/link";
import { adminSignOut } from "@/app/admin/actions";
import styles from "./StaffLayout.module.css";

export default function StaffLayout({ user, children }: { user: User; children: ReactNode }) {
  const metadata = user.user_metadata as Record<string, unknown>;
  const name =
    typeof metadata.staff_display_name === "string" && metadata.staff_display_name.trim()
      ? metadata.staff_display_name.trim()
      : typeof metadata.full_name === "string" && metadata.full_name.trim()
        ? metadata.full_name.trim()
        : "Store Staff";

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link href="/admin/staff" className={styles.brand}>
          <Image src="/assets/brand/logo-sidebar.png" alt="LNR Cycle Center" width={34} height={46} />
          <span><strong>LNR Cycle Center</strong><small>Staff workspace</small></span>
        </Link>
        <nav className={styles.nav} aria-label="Staff navigation">
          <span className={styles.navLabel}>WORKSPACE</span>
          <Link href="/admin/staff" className={styles.navLink} aria-current="page">Overview</Link>
        </nav>
        <a className={styles.visitSite} href="/" target="_blank" rel="noreferrer">Visit storefront ↗</a>
        <div className={styles.sideFooter}>
          <span>Signed in as</span>
          <strong>{name}</strong>
          <small>Store Staff</small>
          <form action={adminSignOut}>
            <button type="submit">Sign out</button>
          </form>
        </div>
      </aside>

      <main className={styles.main}>
        <header className={styles.header}>
          <div><span>WORKSPACE / STAFF</span><strong>Store Operations</strong></div>
          <div className={styles.identity}><span className={styles.avatar}>{name.split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()}</span><span><strong>{name}</strong><small>Store Staff</small></span></div>
        </header>
        <div className={styles.content}>{children}</div>
      </main>
    </div>
  );
}
