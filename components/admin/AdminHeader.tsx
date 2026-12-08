"use client";

import type { User } from "@supabase/supabase-js";
import { usePathname } from "next/navigation";
import styles from "./AdminHeader.module.css";
import { isStaff } from "@/lib/auth/roles";
import StaffNotificationBell from "./StaffNotificationBell";
import StaffAvailabilityControl from "./StaffAvailabilityControl";

const names: Record<string, string> = {
  dashboard: "Overview",
  orders: "Orders",
  "work-queue": "Work Queue",
  inventory: "Inventory",
  products: "Products",
  events: "Events",
  registrations: "Events",
  customers: "Accounts",
  "staff-accounts": "Staff Accounts",
  messages: "Messages",
  settings: "Settings",
};

export default function AdminHeader({ user }: { user: User | null }) {
  const path = usePathname();
  const section = names[path.split("/")[2] ?? "dashboard"] ?? "Overview";
  const staff = isStaff(user);
  const meta = user?.user_metadata as Record<string, unknown> | undefined;
  const name =
    !staff && typeof meta?.admin_display_name === "string" && meta.admin_display_name.trim()
      ? meta.admin_display_name.trim()
      : staff && typeof meta?.staff_display_name === "string" && meta.staff_display_name.trim()
        ? meta.staff_display_name.trim()
      : typeof meta?.full_name === "string" && meta.full_name.trim()
        ? meta.full_name.trim()
        : "Administrator";
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return (
    <header className={styles.header}>
      <div className={styles.breadcrumb}>
        <span>Workspace</span><span aria-hidden="true">/</span><strong>{section}</strong>
      </div>
      <div className={styles.actions}>
        {staff ? <StaffAvailabilityControl /> : null}
        {staff ? <StaffNotificationBell /> : null}
        <div className={styles.identity}>
        <div className={styles.text}>
          <p className={styles.name}>{name}</p>
          <p className={styles.role}>{staff ? "Store Staff" : "Administrator"}</p>
        </div>
        <span className={styles.avatar} aria-hidden="true">{initials}</span>
        </div>
      </div>
    </header>
  );
}
