"use server";

import { revalidatePath } from "next/cache";
import type { User } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";

export type StaffCreateState = {
  error: string | null;
  success: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createStaffAccountAction(
  _previous: StaffCreateState,
  formData: FormData,
): Promise<StaffCreateState> {
  await requireAdmin();

  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!fullName || fullName.length > 80) {
    return { error: "Enter a staff name (maximum 80 characters).", success: null };
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return { error: "Enter a valid email address.", success: null };
  }
  if (password.length < 10 || password.length > 72) {
    return { error: "The temporary password must be 10–72 characters long.", success: null };
  }

  const admin = getAdminClient();
  if (!admin) {
    return { error: "Staff account management is unavailable. Check the Supabase service-role configuration.", success: null };
  }

  // Check Auth first. A customer profile can be removed independently of its
  // Auth identity, and an interrupted signup can also leave an Auth-only user.
  // Reuse only an unlinked, non-privileged identity; never silently convert a
  // live customer or administrator account into staff.
  const perPage = 1000;
  let existingUser: User | null = null;
  let lookupComplete = false;

  for (let page = 1; page <= 100; page += 1) {
    const { data: usersPage, error: lookupError } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });

    if (lookupError) {
      console.error("[staff] existing Auth account lookup failed:", lookupError.message);
      return {
        error: "We couldn't verify whether this email is already registered. Please try again.",
        success: null,
      };
    }

    existingUser = usersPage.users.find(
      (candidate) => candidate.email?.trim().toLowerCase() === email,
    ) ?? null;

    if (existingUser) {
      lookupComplete = true;
      break;
    }

    if (usersPage.users.length < perPage) {
      lookupComplete = true;
      break;
    }
  }

  if (!lookupComplete) {
    console.error("[staff] Auth account lookup reached its pagination limit.");
    return {
      error: "We couldn't finish checking existing accounts. Please try again.",
      success: null,
    };
  }

  if (existingUser) {
    const existingRole = existingUser.app_metadata?.role;

    if (existingRole === "admin") {
      return {
        error: "This email is already assigned to an administrator account. It cannot be converted to staff.",
        success: null,
      };
    }

    if (existingRole === "staff") {
      return {
        error: "A staff login with this email already exists. Check the Staff Accounts list, including disabled accounts.",
        success: null,
      };
    }

    if (existingRole && existingRole !== "customer") {
      return {
        error: "This email is assigned to another account role and cannot be converted from this form.",
        success: null,
      };
    }

    // Check both the Auth link and the email. This also protects legacy
    // customer rows whose auth_user_id has not been populated.
    const { data: linkedCustomer, error: linkedCustomerError } = await admin
      .from("customers")
      .select("id")
      .eq("auth_user_id", existingUser.id)
      .limit(1);

    if (linkedCustomerError) {
      console.error("[staff] linked customer lookup failed:", linkedCustomerError.message);
      return {
        error: "We couldn't verify whether this login is still linked to a customer profile. No account was changed.",
        success: null,
      };
    }

    // Compare normalized addresses case-insensitively. Escape LIKE wildcards
    // so characters such as "_" or "%" in a valid email are treated literally.
    const escapedEmailPattern = email.replace(/[\\%_]/g, "\\    const { data: emailCustomer, error: emailCustomerError } = await admin
      .from("customers")
      .select("id")
      .eq("email", email)
      .limit(1);");
    const { data: emailCustomer, error: emailCustomerError } = await admin
      .from("customers")
      .select("id")
      .ilike("email", escapedEmailPattern)
      .limit(1);

    if (emailCustomerError) {
      console.error("[staff] customer email lookup failed:", emailCustomerError.message);
      return {
        error: "We couldn't verify whether this email is still linked to a customer profile. No account was changed.",
        success: null,
      };
    }

    if ((linkedCustomer?.length ?? 0) > 0 || (emailCustomer?.length ?? 0) > 0) {
      return {
        error: "This email is still linked to a customer profile. The customer account was left untouched; remove or resolve that customer profile before creating a separate staff login.",
        success: null,
      };
    }

    // The Auth identity is orphaned from the customer directory. Recover that
    // same identity as staff so the unique email is not blocked by a ghost
    // login. The admin explicitly supplied the staff name and new password.
    const { error: recoverError } = await admin.auth.admin.updateUserById(existingUser.id, {
      password,
      email_confirm: true,
      user_metadata: {
        ...existingUser.user_metadata,
        full_name: fullName,
        staff_display_name: fullName,
      },
      app_metadata: {
        ...existingUser.app_metadata,
        role: "staff",
        staff_disabled: false,
      },
    });

    if (recoverError) {
      console.error("[staff] orphaned Auth account recovery failed:", recoverError.message);
      return {
        error: "The existing login was found, but it couldn't be recovered as a staff account. Please try again.",
        success: null,
      };
    }

    revalidatePath("/admin/customers");
    revalidatePath("/admin/staff-accounts");
    revalidatePath("/admin/dashboard");
    return {
      error: null,
      success: `Recovered the existing login and created staff access for ${fullName}.`,
    };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, staff_display_name: fullName },
    app_metadata: { role: "staff", staff_disabled: false },
  });

  if (error || !data.user) {
    console.error("[staff] create account failed:", error?.message);
    return {
      error: /already|registered|exists/i.test(error?.message ?? "")
        ? "This email was registered moments ago. Refresh the Staff Accounts list and try again."
        : "The staff account could not be created. Please try again.",
      success: null,
    };
  }

  revalidatePath("/admin/customers");
  revalidatePath("/admin/staff-accounts");
  return { error: null, success: `Staff account created for ${fullName}.` };
}

export async function deleteStaffAccountAction(
  userId: string,
): Promise<{ error: string | null }> {
  const actor = await requireAdmin();

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return { error: "Invalid staff account." };
  }
  if (actor.id === userId) {
    return { error: "You cannot delete your own account." };
  }

  const admin = getAdminClient();
  if (!admin) return { error: "Staff account management is unavailable." };

  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user || data.user.app_metadata?.role !== "staff") {
    return { error: "That staff account could not be found." };
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    console.error("[staff] account deletion failed:", deleteError.message);
    return { error: "The staff account could not be deleted. Please try again." };
  }

  revalidatePath("/admin/customers");
  revalidatePath("/admin/staff-accounts");
  revalidatePath("/admin/dashboard");
  return { error: null };
}

export async function toggleStaffAccountStatusAction(
  userId: string,
  active: boolean,
): Promise<{ error: string | null }> {
  await requireAdmin();

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return { error: "Invalid staff account." };
  }

  const admin = getAdminClient();
  if (!admin) return { error: "Staff account management is unavailable." };

  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user || data.user.app_metadata?.role !== "staff") {
    return { error: "That staff account could not be found." };
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...data.user.app_metadata,
      role: "staff",
      staff_disabled: !active,
    },
  });

  if (updateError) {
    console.error("[staff] status update failed:", updateError.message);
    return { error: "The staff account status could not be updated." };
  }

  revalidatePath("/admin/customers");
  revalidatePath("/admin/staff-accounts");
  return { error: null };
}
