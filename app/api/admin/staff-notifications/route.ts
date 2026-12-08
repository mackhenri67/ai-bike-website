import { NextRequest, NextResponse } from "next/server";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await requireAdminOrStaff();
  if (!isStaff(user)) return NextResponse.json({ notifications: [], unreadCount: 0 });

  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "Notifications are unavailable." }, { status: 503 });

  const [rows, unread] = await Promise.all([
    admin.from("admin_staff_notifications")
      .select("id,notification_type,title,message,href,entity_type,entity_id,read_at,created_at")
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(25),
    admin.from("admin_staff_notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", user.id)
      .is("read_at", null),
  ]);

  if (rows.error || unread.error) {
    return NextResponse.json({ error: "Staff notifications are not set up yet. Apply migration 0050." }, { status: 503 });
  }
  return NextResponse.json({ notifications: rows.data ?? [], unreadCount: unread.count ?? 0 });
}

export async function PATCH(request: NextRequest) {
  const user = await requireAdminOrStaff();
  if (!isStaff(user)) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "Notifications are unavailable." }, { status: 503 });

  let body: { id?: string; markAll?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid notification request." }, { status: 400 });
  }

  let query = admin.from("admin_staff_notifications").update({ read_at: new Date().toISOString() })
    .eq("recipient_id", user.id).is("read_at", null);
  if (!body.markAll) {
    if (typeof body.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)) {
      return NextResponse.json({ error: "Choose a valid notification." }, { status: 400 });
    }
    query = query.eq("id", body.id);
  }

  const { error } = await query;
  if (error) return NextResponse.json({ error: "The notification could not be marked as read." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
