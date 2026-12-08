import "server-only";
import { redirect } from "next/navigation";
import { getAdminUser, getUser } from "@/lib/supabase/server";
import { isAdmin, isStaff } from "./roles";

export async function requireAdmin() {
  const user = await getAdminUser();
  if (!user || !isAdmin(user)) redirect("/admin/login");
  return user;
}

/** Route guard for the separate staff workspace; admins can also pass this guard. */
export async function requireAdminOrStaff() {
  const user = await getAdminUser();
  if (!user || (!isAdmin(user) && !isStaff(user))) redirect("/admin/login");
  return user;
}

export async function requireCustomer(loginPath = "/login") {
  const user = await getUser();
  if (!user) redirect(loginPath);
  return user;
}
