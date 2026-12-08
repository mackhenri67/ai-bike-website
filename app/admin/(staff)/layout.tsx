import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isAdmin } from "@/lib/auth/roles";
import StaffLayout from "@/components/admin/StaffLayout";

export const dynamic = "force-dynamic";

export default async function StaffPortalLayout({ children }: { children: ReactNode }) {
  const user = await requireAdminOrStaff();
  if (isAdmin(user)) redirect("/admin/dashboard");
  return <StaffLayout user={user}>{children}</StaffLayout>;
}
