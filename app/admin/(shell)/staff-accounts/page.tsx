import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staff Accounts | LNR Cycle Center" };

export default async function StaffAccountsRedirectPage() {
  await requireAdmin();
  redirect("/admin/customers?tab=staff");
}
