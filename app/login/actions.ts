"use server";

import { getPrivilegedAccountForUser } from "@/lib/auth/privileged-account";
import { clearSessionCookies } from "@/lib/auth/clear-session-cookies";
import { redirect } from "next/navigation";
import { createAdminSessionClient, createClient } from "@/lib/supabase/server";
import { sanitizeNext } from "@/lib/navigation";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { getCustomerDefaultLocation } from "@/lib/data/customer/locations";

export type LoginState = {
  error: string | null;
  accountType?: "administrator" | "staff";
};
export type ForgotState = { status: "idle" | "sending" | "sent" | "error"; message: string | null };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function customerLogin(
  prevState: LoginState | undefined,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = sanitizeNext(String(formData.get("next") ?? ""), "/profile");

  if (!email || !password) return { error: "Please enter your email address and password." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Please enter a valid email address." };

  const supabase = await createClient();
  if (!supabase) {
    return { error: "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your environment variables before signing in." };
  }

  const { data: signInData, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error("[auth] customer signInWithPassword failed:", error.code, error.message);
    if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message)) {
      return { error: "Your email address has not been confirmed yet. Check your inbox for the confirmation link." };
    }
    return { error: "Invalid email or password. Please try again." };
  }

  const user = signInData.user;
  if (!user) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "We couldn't load your account after signing in. Please try again." };
  }

  const privilegedAccount = await getPrivilegedAccountForUser(user);
  if (privilegedAccount) {
    // Keep privileged identities out of the customer session namespace. First
    // establish the admin cookie, then remove only the customer cookie storage.
    // Calling auth.signOut here would revoke the refresh token we're transferring.
    if (!privilegedAccount.active) {
      await supabase.auth.signOut({ scope: "local" });
      const adminClient = await createAdminSessionClient();
      await adminClient?.auth.signOut({ scope: "local" });
      return { error: "This staff account is currently disabled. Please contact an administrator." };
    }

    if (!signInData.session) {
      await supabase.auth.signOut({ scope: "local" });
      return { error: "We couldn't establish your admin session. Please sign in at the admin login page." };
    }

    const adminClient = await createAdminSessionClient();
    if (!adminClient) {
      await supabase.auth.signOut({ scope: "local" });
      return { error: "The admin sign-in service is unavailable. Please try again." };
    }

    const { error: sessionError } = await adminClient.auth.setSession({
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
    });
    if (sessionError) {
      console.error("[auth] could not transfer privileged login to admin session:", sessionError.message);
      await adminClient.auth.signOut({ scope: "local" });
      await supabase.auth.signOut({ scope: "local" });
      return { error: "We couldn't open the admin workspace. Please try signing in at /admin/login." };
    }

    await clearSessionCookies("customer");

    return {
      error: null,
      accountType: privilegedAccount.accountType,
    };
  }

  const { data: { user: verifiedUser } } = await supabase.auth.getUser();
  if (!verifiedUser) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "We couldn't load your account after signing in. Please try again." };
  }

  const customer = await getOrCreateCustomer(user);
  const location = customer ? await getCustomerDefaultLocation(customer.id) : null;
  if (!location) redirect(`/location?next=${encodeURIComponent(next)}`);
  redirect(next);
}

export async function customerForgotPassword(
  prevState: ForgotState | undefined,
  formData: FormData,
): Promise<ForgotState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!EMAIL_PATTERN.test(email)) {
    return { status: "error", message: "Enter a valid email address to request a password reset." };
  }

  const supabase = await createClient();
  if (!supabase) {
    return { status: "error", message: "Supabase is not configured. Add the Supabase environment variables before requesting a reset." };
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/reset-password`,
  });

  if (error) {
    console.error("[auth] customer resetPasswordForEmail failed:", error.code, error.message);
    return { status: "error", message: "We couldn't send a reset link right now. Please try again or contact the store." };
  }

  return { status: "sent", message: "If that email exists, a password reset link has been sent." };
}

/** Clear a privileged session when the user chooses to return to customer login. */
export async function clearRoutedAdminSession(): Promise<{ error: string | null }> {
  const adminClient = await createAdminSessionClient();
  if (!adminClient) return { error: "The admin session could not be cleared. Please refresh the page and try again." };
  const { error } = await adminClient.auth.signOut({ scope: "local" });
  if (error) {
    console.error("[auth] failed to clear routed admin session:", error.message);
    return { error: "The admin session could not be cleared. Please try again." };
  }
  return { error: null };
}
