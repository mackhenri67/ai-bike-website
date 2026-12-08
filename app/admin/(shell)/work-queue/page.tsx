import type { Metadata } from "next";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isAdmin, isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";
import { listOrders } from "@/lib/data/admin/orders";
import WorkQueueManager, { type WorkQueueOrder, type WorkQueueStaff } from "@/components/admin/work-queue/WorkQueueManager";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Work Queue | LNR Cycle Center" };

export default async function AdminWorkQueuePage() {
  const user = await requireAdminOrStaff();
  const admin = getAdminClient();
  const orderResult = await listOrders();

  if (!admin) {
    return <section className={styles.page}><h1>Work Queue</h1><p className={styles.error}>The staff work queue is unavailable. Check the Supabase service-role configuration.</p></section>;
  }

  const [assignmentResult, staffResult] = await Promise.all([
    admin.from("admin_order_assignments").select("order_id,assigned_staff_id,assigned_at"),
    isAdmin(user) ? admin.auth.admin.listUsers({ page: 1, perPage: 1000 }) : Promise.resolve({ data: { users: [] }, error: null }),
  ]);

  const assignments = (assignmentResult.data ?? []) as { order_id: string; assigned_staff_id: string; assigned_at: string }[];
  const visibleAssignments = isStaff(user) ? assignments.filter((item) => item.assigned_staff_id === user.id) : assignments;
  const visibleOrderIds = new Set(visibleAssignments.map((item) => item.order_id));
  const sourceOrders = orderResult.data ?? [];
  const selectedOrders = isStaff(user)
    ? sourceOrders.filter((order) => visibleOrderIds.has(order.id))
    : sourceOrders;
  const selectedIds = selectedOrders.map((order) => order.id);
  const notesResult = selectedIds.length
    ? await admin.from("admin_order_internal_notes")
        .select("id,order_id,author_id,author_name,author_email,author_role,note,created_at")
        .in("order_id", selectedIds)
        .order("created_at", { ascending: false })
        .limit(600)
    : { data: [], error: null };

  const users = staffResult.data?.users ?? [];
  const staff: WorkQueueStaff[] = users
    .filter((item) => item.app_metadata?.role === "staff" && item.app_metadata?.staff_disabled !== true)
    .map((item) => ({
      id: item.id,
      name: String(item.user_metadata?.staff_display_name ?? item.user_metadata?.full_name ?? "Store Staff"),
      email: item.email ?? "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const staffById = new Map(staff.map((item) => [item.id, item.name]));
  const assignmentByOrder = new Map(assignments.map((item) => [item.order_id, item]));
  const notes = (notesResult.data ?? []) as {
    id: string; order_id: string; author_id: string | null; author_name: string;
    author_email: string | null; author_role: "admin" | "staff"; note: string; created_at: string;
  }[];

  const orders: WorkQueueOrder[] = selectedOrders.map((order) => {
    const assignment = assignmentByOrder.get(order.id);
    return {
      id: order.id,
      orderNumber: order.order_number,
      customer: order.customer_name,
      total: Number(order.total ?? 0),
      status: order.status,
      paymentStatus: order.payment_status,
      createdAt: order.created_at,
      assignedStaffId: assignment?.assigned_staff_id ?? null,
      assignedStaffName: assignment ? staffById.get(assignment.assigned_staff_id) ?? "Staff account" : null,
      notes: notes.filter((note) => note.order_id === order.id),
    };
  });

  const errors = [
    orderResult.error,
    assignmentResult.error ? "Staff assignment is not set up yet. Apply supabase/migrations/0050_staff_operations_workspace.sql in Supabase SQL Editor." : null,
    notesResult.error ? "Internal notes are not available until migration 0050 is applied." : null,
  ].filter(Boolean);

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>TEAM COORDINATION</p>
          <h1 className={styles.title}>Work Queue</h1>
          <p className={styles.description}>{isAdmin(user) ? "Assign orders to staff and keep internal handoff notes in one place." : "Your assigned orders and private handoff notes from the LNR team."}</p>
        </div>
        <span className={styles.role}>{isAdmin(user) ? "Administrator view" : "My assigned work"}</span>
      </header>
      {errors.length ? <p className={styles.error} role="alert">{errors.join(" ")}</p> : null}
      <WorkQueueManager
        orders={orders}
        staff={staff}
        isAdmin={isAdmin(user)}
        currentUserId={user.id}
        loadError={assignmentResult.error ? "Assignments are unavailable until migration 0050 is applied." : null}
      />
    </section>
  );
}
