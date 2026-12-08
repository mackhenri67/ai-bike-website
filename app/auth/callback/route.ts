import { NextResponse } from "next/server";
import { createClient, createAdminSessionClient } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/auth/roles";
import { sanitizeNext } from "@/lib/navigation";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { getCustomerDefaultLocation } from "@/lib/data/customer/locations";

function adminDestination(value: string | null) {
  const candidate = sanitizeNext(value, "/admin");
  return candidate.startsWith("/admin/event-check-in/")
    ? candidate
    : "/admin";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const area = url.searchParams.get("area");

  // Administrator OAuth uses the dedicated admin cookie/session. Never
  // exchange an admin OAuth code into the customer session.
  if (area === "admin") {
    const adminClient = await createAdminSessionClient();

    if (code && adminClient) {
      const { data, error } = await adminClient.auth.exchangeCodeForSession(code);

      if (!error && data.user && isAdmin(data.user)) {
        return NextResponse.redirect(
          new URL(adminDestination(url.searchParams.get("next")), url.origin),
        );
      }

      // A Google account without the pre-existing trusted admin role is
      // explicitly denied and its admin-area session is cleared.
      if (data.user) {
        await adminClient.auth.signOut({ scope: "local" });
        return NextResponse.redirect(
          new URL("/admin/login?google=unauthorized", url.origin),
        );
      }
    }

    return NextResponse.redirect(
      new URL("/admin/login?google=failed", url.origin),
    );
  }

  const next = sanitizeNext(url.searchParams.get("next"), "/profile");
  const client = await createClient();

  if (code && client) {
    const { data, error } = await client.auth.exchangeCodeForSession(code);

    if (!error && data.user && !isAdmin(data.user)) {
      // Keep Google sign-ins consistent with password sign-ins: create the
      // customer directory row when needed and ask first-time customers to
      // save a delivery location before continuing.
      const customer = await getOrCreateCustomer(data.user);
      const location = customer
        ? await getCustomerDefaultLocation(customer.id)
        : null;
      const destination =
        customer && !location
          ? `/location?next=${encodeURIComponent(next)}`
          : next;

      return NextResponse.redirect(new URL(destination, url.origin));
    }

    if (data.user && isAdmin(data.user)) {
      await client.auth.signOut({ scope: "local" });
    }
  }

  return NextResponse.redirect(
    new URL("/login?confirmation=failed", url.origin),
  );
}
