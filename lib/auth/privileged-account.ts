"use server";

import "server-only";
import type { User } from "@supabase/supabase-js";
import { getAdminClient } from "@/lib/supabase/admin";

export type PrivilegedAccountType = "administrator" | "staff";

export type PrivilegedAccount = {
  accountType: PrivilegedAccountType;
  active: boolean;
};

function fromUserMetadata(user: User | null | undefined): PrivilegedAccount | null {
  if (!user) return null;

  const role = user.app_metadata?.role;
  if (role === "admin") {
    return { accountType: "administrator", active: true };
  }
  if (role === "staff") {
    return {
      accountType: "staff",
      active: user.app_metadata?.staff_disabled !== true,
    };
  }
  return null;
}

/**
 * Resolve a signed-in identity against Supabase Auth's canonical user record.
 * This avoids relying only on possibly stale role metadata returned in an
 * OAuth callback or password sign-in response.
 */
export async function getPrivilegedAccountForUser(
  user: User | null | undefined,
): Promise<PrivilegedAccount | null> {
  if (!user) return null;

  const admin = getAdminClient();
  if (!admin) return fromUserMetadata(user);

  const { data, error } = await admin.auth.admin.getUserById(user.id);
  if (error || !data.user) {
    console.error("[auth] could not verify privileged role from canonical user record:", error?.message);
    return fromUserMetadata(user);
  }

  // When the canonical lookup succeeds, trust it over the callback's token data.
  return fromUserMetadata(data.user);
}

/**
 * Locate an existing privileged account during customer registration.
 * This is used only to show the correct sign-in guidance; it never creates
 * or transfers a privileged session based on an email address alone.
 */
export async function findPrivilegedAccountByEmail(
  email: string,
): Promise<PrivilegedAccount | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  const admin = getAdminClient();
  if (!admin) return null;

  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      console.error("[auth] could not check an existing privileged signup email:", error.message);
      return null;
    }

    const match = data.users.find(
      (candidate) => candidate.email?.trim().toLowerCase() === normalizedEmail,
    );
    if (match) return fromUserMetadata(match);
    if (data.users.length < perPage) return null;
  }

  console.error("[auth] privileged signup email lookup reached its pagination limit.");
  return null;
}
