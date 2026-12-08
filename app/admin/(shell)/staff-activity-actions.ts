"use server";

import { requireAdminOrStaff } from "@/lib/auth/guards";
import { recordStaffActivity } from "@/lib/admin/staff-activity";

const TRACKED_PAGES: Array<{ match: (path: string) => boolean; label: string }> = [
  { match: (path) => path === "/admin/dashboard", label: "Dashboard" },
  { match: (path) => path === "/admin/orders" || path.startsWith("/admin/orders/"), label: "Orders" },
  { match: (path) => path === "/admin/events" || path.startsWith("/admin/events/"), label: "Events" },
  { match: (path) => path === "/admin/registrations" || path.startsWith("/admin/registrations/"), label: "Event registrations" },
  { match: (path) => path === "/admin/messages" || path.startsWith("/admin/messages/"), label: "Messages" },
  { match: (path) => path.startsWith("/admin/event-check-in/"), label: "Event check-in" },
];

export async function recordStaffPageViewAction(path: string): Promise<void> {
  if (typeof path !== "string" || path.length > 300 || !path.startsWith("/admin/")) return;
  const normalizedPath = path.split("?")[0].split("#")[0];
  const page = TRACKED_PAGES.find((candidate) => candidate.match(normalizedPath));
  if (!page) return;

  const user = await requireAdminOrStaff();
  await recordStaffActivity(user, {
    action: "page_view",
    description: `Opened the ${page.label} page`,
    entityType: "page",
    entityId: normalizedPath,
    entityLabel: page.label,
  });
}
