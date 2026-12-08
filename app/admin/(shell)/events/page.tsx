import type { Metadata } from "next";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isAdmin, isStaff } from "@/lib/auth/roles";
import { listAdminEvents, listAllRegistrations } from "@/lib/data/admin/events";
import EventsWorkspace from "@/components/admin/events/EventsWorkspace";

export const metadata: Metadata = { title: "Events | LnR Cycle Center" };
export const dynamic = "force-dynamic";

export default async function AdminEventsPage() {
  const user = await requireAdminOrStaff();
  const canManageEvents = !isStaff(user);
  const [events, signups] = await Promise.all([
    listAdminEvents(),
    listAllRegistrations(),
  ]);
  return (
    <EventsWorkspace
      events={events.data ?? []}
      registrations={signups.data ?? []}
      eventError={events.error}
      signupError={signups.error}
      canManageEvents={canManageEvents}
      canManageRefunds={isAdmin(user)}
    />
  );
}
