import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
};

type CustomerNotificationsContext =
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      customer: NonNullable<Awaited<ReturnType<typeof getCustomerByAuthUserId>>>;
      admin: NonNullable<ReturnType<typeof getAdminClient>>;
    };

async function customerNotificationsContext(): Promise<CustomerNotificationsContext> {
  const user = await getUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sign in to view notifications." },
        { status: 401, headers: NO_STORE },
      ),
    };
  }

  const customer = await getCustomerByAuthUserId(user.id);
  if (!customer) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Customer account could not be found." },
        { status: 404, headers: NO_STORE },
      ),
    };
  }

  const admin = getAdminClient();
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Notifications are temporarily unavailable." },
        { status: 503, headers: NO_STORE },
      ),
    };
  }

  return { ok: true, customer, admin };
}

export async function GET(): Promise<NextResponse> {
  const context = await customerNotificationsContext();
  if (!context.ok) return context.response;

  const { customer, admin } = context;
  const [feed, orderCount, eventCount] = await Promise.all([
    admin
      .from("customer_notifications")
      .select("id,section,notification_type,title,message,href,created_at,read_at")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false })
      .limit(30),
    admin
      .from("customer_notifications")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", customer.id)
      .eq("section", "orders")
      .is("read_at", null),
    admin
      .from("customer_notifications")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", customer.id)
      .eq("section", "events")
      .is("read_at", null),
  ]);

  const error = feed.error ?? orderCount.error ?? eventCount.error;
  if (error) {
    return NextResponse.json(
      { error: "Notifications could not be loaded." },
      { status: 500, headers: NO_STORE },
    );
  }

  const unreadOrderCount = orderCount.count ?? 0;
  const unreadEventCount = eventCount.count ?? 0;
  return NextResponse.json(
    {
      notifications: (feed.data ?? []).map((item) => ({
        ...item,
        // Never return arbitrary external destinations to the customer UI.
        href: typeof item.href === "string" && item.href.startsWith("/") && !item.href.startsWith("//")
          ? item.href
          : "/profile",
      })),
      unreadOrderCount,
      unreadEventCount,
      unreadCount: unreadOrderCount + unreadEventCount,
    },
    { headers: NO_STORE },
  );
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const context = await customerNotificationsContext();
  if (!context.ok) return context.response;

  const payload = await request.json().catch(() => null) as
    | { action?: unknown; id?: unknown; section?: unknown }
    | null;
  if (
    !payload ||
    !["read", "read_all", "read_section"].includes(String(payload.action))
  ) {
    return NextResponse.json(
      { error: "Invalid notification update." },
      { status: 400, headers: NO_STORE },
    );
  }

  const { customer, admin } = context;
  const update = admin
    .from("customer_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("customer_id", customer.id)
    .is("read_at", null);

  if (payload.action === "read_section") {
    if (payload.section !== "orders" && payload.section !== "events") {
      return NextResponse.json(
        { error: "Invalid notification section." },
        { status: 400, headers: NO_STORE },
      );
    }
    const { error } = await admin
      .from("customer_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("customer_id", customer.id)
      .eq("section", payload.section)
      .is("read_at", null);
    if (error) {
      return NextResponse.json(
        { error: "Section notifications could not be marked as read." },
        { status: 500, headers: NO_STORE },
      );
    }
    return NextResponse.json({ saved: true }, { headers: NO_STORE });
  }

  if (payload.action === "read_all") {
    const { error } = await update;
    if (error) {
      return NextResponse.json(
        { error: "Notifications could not be marked as read." },
        { status: 500, headers: NO_STORE },
      );
    }
    return NextResponse.json({ saved: true }, { headers: NO_STORE });
  }

  if (
    typeof payload.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.id)
  ) {
    return NextResponse.json(
      { error: "Invalid notification reference." },
      { status: 400, headers: NO_STORE },
    );
  }

  const { error } = await admin
    .from("customer_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", payload.id)
    .eq("customer_id", customer.id)
    .is("read_at", null);

  if (error) {
    return NextResponse.json(
      { error: "Notification could not be marked as read." },
      { status: 500, headers: NO_STORE },
    );
  }
  return NextResponse.json({ saved: true }, { headers: NO_STORE });
}
