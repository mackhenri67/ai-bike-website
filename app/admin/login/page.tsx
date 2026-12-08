import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { isAdmin, isStaff } from "@/lib/auth/roles";
import { getAdminUser } from "@/lib/supabase/server";
import LoginForm from "./login-form";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in | LnR Cycle Center",
  description: "Sign in to the LnR Cycle Center administrator or staff workspace.",
};

type AdminLoginSearchParams = {
  next?: string | string[];
  google?: string | string[];
};

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<AdminLoginSearchParams>;
}) {
  const params = await searchParams;
  const requestedNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const googleStatus = Array.isArray(params.google) ? params.google[0] : params.google;
  const redirectTo =
    requestedNext?.startsWith("/admin/event-check-in/") &&
    !requestedNext.startsWith("//") &&
    !requestedNext.includes("\\")
      ? requestedNext
      : "/admin";
  const user = await getAdminUser();

  if (isAdmin(user)) redirect(redirectTo);
  if (isStaff(user)) {
    redirect(redirectTo.startsWith("/admin/event-check-in/") ? redirectTo : "/admin/dashboard");
  }

  const googleError =
    googleStatus === "unauthorized"
      ? "This Google account does not have administrator or active staff access. Contact the store administrator."
      : googleStatus === "failed"
        ? "Google sign-in could not be completed. Please try again or use your staff or administrator email and password."
        : null;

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
          <h2 className={styles.cardTitle} id="login-title">Log In</h2>
          <LoginForm redirectTo={redirectTo} googleError={googleError} />
        </section>
      </div>
      <footer className={styles.footer}>© LNR Cycle Center 2026</footer>
    </main>
  );
}
