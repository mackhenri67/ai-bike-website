import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/auth/roles";
import { getAdminUser } from "@/lib/supabase/server";
import LoginForm from "./login-form";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in | LnR Cycle Center",
  description: "Sign in to the LnR Cycle Center administrator panel.",
};

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const params = await searchParams;
  const requestedNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const redirectTo = requestedNext?.startsWith("/admin/event-check-in/")
    && !requestedNext.startsWith("//")
    && !requestedNext.includes("\\")
    ? requestedNext
    : "/admin";
  const user = await getAdminUser();

  // Preserve the scanned ticket URL through administrator sign-in.
  if (isAdmin(user)) {
    redirect(redirectTo);
  }

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <div className={styles.brand}>
          <Image
            src="/assets/brand/logo-lnr.png"
            alt="LnR Cycle Center logo"
            fill
            priority
            sizes="240px"
            className={styles.brandImage}
          />
        </div>

        <h1 className={styles.heading}>Administrator</h1>

        <section className={styles.card} aria-labelledby="login-title">
          <h2 className={styles.cardTitle} id="login-title">
            Log In
          </h2>
          <LoginForm redirectTo={redirectTo} />
        </section>
      </div>

      <footer className={styles.footer}>© LNR Cycle Center 2026</footer>
    </main>
  );
}
