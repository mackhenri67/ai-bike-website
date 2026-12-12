"use server";

import { revalidatePath } from "next/cache";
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
        ? "An account with this email already exists."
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
