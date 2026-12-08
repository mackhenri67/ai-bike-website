import { NextRequest, NextResponse } from "next/server";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const ALLOWED = new Set(["available", "busy", "away"]);

export async function GET() {
  const user = await requireAdminOrStaff();
  if (!isStaff(user)) return NextResponse.json({ error: "Staff access required." }, { status: 403 });
  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ status: "available", error: "Availability is unavailable." }, { status: 503 });

  const { data, error } = await admin.from("admin_staff_presence")
    .select("status,updated_at").eq("staff_id", user.id).maybeSingle();
  if (error) return NextResponse.json({ status: "available", error: "Apply migration 0050 to enable availability." }, { status: 503 });
  return NextResponse.json({ status: data?.status ?? "available", updatedAt: data?.updated_at ?? null });
}

export async function POST(request: NextRequest) {
  const user = await requireAdminOrStaff();
  if (!isStaff(user)) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  let body: { status?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid availability request." }, { status: 400 });
  }
  if (typeof body.status !== "string" || !ALLOWED.has(body.status)) {
    return NextResponse.json({ error: "Choose Available, Busy, or Away." }, { status: 400 });
  }

  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "Availability is unavailable." }, { status: 503 });
  const { error } = await admin.from("admin_staff_presence").upsert({
    staff_id: user.id,
    status: body.status,
    updated_at: new Date().toISOString(),
  }, { onConflict: "staff_id" });
  if (error) return NextResponse.json({ error: "Availability could not be saved. Apply migration 0050." }, { status: 503 });
  return NextResponse.json({ ok: true, status: body.status });
}
