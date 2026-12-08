import type { User } from "@supabase/supabase-js";

type RoleUser = Pick<User, "app_metadata"> | null | undefined;

export function isAdmin(user: RoleUser): boolean {
  return user?.app_metadata?.role === "admin";
}

/** True for all staff identities, including suspended staff, so they never enter customer auth flows. */
export function isStaffAccount(user: RoleUser): boolean {
  return user?.app_metadata?.role === "staff";
}

/** Only active staff are permitted into the staff workspace. */
export function isStaff(user: RoleUser): boolean {
  return isStaffAccount(user) && user?.app_metadata?.staff_disabled !== true;
}

export function isAdminOrStaff(user: RoleUser): boolean {
  return isAdmin(user) || isStaffAccount(user);
}
