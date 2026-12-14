"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { sanitizeNext } from "@/lib/navigation";
import { findPrivilegedAccountByEmail } from "@/lib/auth/privileged-account";

export type SignUpState = {
  error: string | null;
  /** True when email confirmation is enabled and the user must click a link. */
  needsEmailConfirmation: boolean;
  message: string | null;
  accountType?: "administrator" | "staff";
  accountDisabled?: boolean;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function existingEmailState(email: string): Promise<SignUpState> {
  const privileged = await findPrivilegedAccountByEmail(email);
  if (privileged) {
    return {
      error: null,
      needsEmailConfirmation: false,
      message: null,
      accountType: privileged.accountType,
      accountDisabled: !privileged.active,
    };
  }

  return {
    error: "An account with this email already exists. Please log in instead.",
    needsEmailConfirmation: false,
    message: null,
  };
}

/**
 * Server Action: creates a customer account without requiring or saving
 * delivery information. Delivery details are collected when the customer
 * proceeds to checkout.
 */
export async function customerSignUp(
  prevState: SignUpState | undefined,
  formData: FormData,
): Promise<SignUpState> {
  if (formData.get("accept_terms") !== "yes") {
    return { error: "Please agree to the Terms and Conditions and acknowledge the Privacy Policy.", needsEmailConfirmation: false, message: null };
  }
  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const phone = String(formData.get("phone") ?? "").trim() || null;
  // Direct /signup visits default to the profile; the cart/checkout flow
  // always passes ?next=/checkout explicitly.
  const next = sanitizeNext(String(formData.get("next") ?? ""), "/profile");

  if (!fullName)
    return {
      error: "Please enter your full name.",
      needsEmailConfirmation: false,
      message: null,
    };
  if (!EMAIL_PATTERN.test(email)) {
    return {
      error: "Please enter a valid email address.",
      needsEmailConfirmation: false,
      message: null,
    };
  }
  if (password.length < 8) {
    return {
      error: "Password must be at least 8 characters long.",
      needsEmailConfirmation: false,
      message: null,
    };
  }
  const supabase = await createClient();
  if (!supabase) {
    return {
      error:
        "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to your environment variables before signing up.",
      needsEmailConfirmation: false,
      message: null,
    };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/auth/callback`,
      data: {
        terms_version: "2026-11-08",
        terms_accepted_at: new Date().toISOString(),
        privacy_acknowledged_version: "2026-11-08",
        full_name: fullName,
        phone: phone ?? undefined,
      },
    },
  });

  const duplicateEmailError = Boolean(
    error && (
      error.code === "user_already_exists" ||
      error.code === "email_taken" ||
      /already registered|already exists/i.test(error.message)
    )
  );
  // Supabase can return a masked existing-user response with an empty
  // identities array when email confirmation is enabled. Treat it as a
  // duplicate before creating any customer directory row.
  const maskedDuplicate = Boolean(
    !error && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0
  );

  if (duplicateEmailError || maskedDuplicate) {
    if (error) console.error("[auth] customer signUp found an existing email:", error.code);
    return existingEmailState(email);
  }

  if (error) {
    console.error("[auth] customer signUp failed:", error.code, error.message);
    return {
      error: error.message,
      needsEmailConfirmation: false,
      message: null,
    };
  }

  const authUserId = data.user?.id;
  if (!authUserId) {
    return {
      error: "We couldn't create your account. Please try again.",
      needsEmailConfirmation: false,
      message: null,
    };
  }

  // Create the customer directory row (service-role, idempotent).
  const admin = getAdminClient();
  if (!admin) {
    return {
      error:
        "The admin backend is not configured. Add SUPABASE_SERVICE_ROLE_KEY to your environment variables.",
      needsEmailConfirmation: false,
      message: null,
    };
  }

  let customer = await admin
    .from("customers")
    .select("id")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  if (!customer.data) {
    customer = await admin
      .from("customers")
      .insert({ auth_user_id: authUserId, full_name: fullName, email, phone })
      .select("id")
      .single();
  }
  if (customer.error || !customer.data) {
    return {
      error: "We couldn't save your profile. Please try again.",
      needsEmailConfirmation: false,
      message: null,
    };
  }

  if (data.session) {
    redirect(next);
  }

  return {
    error: null,
    needsEmailConfirmation: true,
    message: "Almost done! We've saved your account details. Confirm your email address, then sign in. You can add your delivery address when you check out a product or from your profile.",
  };
}
