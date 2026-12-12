import { NextResponse } from "next/server";
import { createClient, createAdminSessionClient } from "@/lib/supabase/server";
import { isAdmin, isAdminOrStaff, isStaff } from "@/lib/auth/roles";
import { sanitizeNext } from "@/lib/navigation";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { getCustomerDefaultLocation } from "@/lib/data/customer/locations";

function adminDestination(value: string | null, staff: boolean) {
  const candidate = sanitizeNext(value, "/admin");
  if (candidate.startsWith("/admin/event-check-in/")) return candidate;
  return staff ? "/admin/dashboard" : "/admin";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const area = url.searchParams.get("area");

  if (area === "admin") {
    const adminClient = await createAdminSessionClient();
    if (code && adminClient) {
      const { data, error } = await adminClient.auth.exchangeCodeForSession(code);
      if (!error && data.user && (isAdmin(data.user) || isStaff(data.user))) {
        return NextResponse.redirect(
          new URL(adminDestination(url.searchParams.get("next"), isStaff(data.user) && !isAdmin(data.user)), url.origin),
        );
      }

      if (data.user) {
        await adminClient.auth.signOut({ scope: "local" });
        return NextResponse.redirect(new URL("/admin/login?google=unauthorized", url.origin));
      }
    }
    return NextResponse.redirect(new URL("/admin/login?google=failed", url.origin));
  }

  const next = sanitizeNext(url.searchParams.get("next"), "/profile");
  const client = await createClient();
  if (code && client) {
    const { data, error } = await client.auth.exchangeCodeForSession(code);

    if (!error && data.user && isAdminOrStaff(data.user)) {
      // Google sign-in started from the customer page. Move an active privileged
      // identity into the dedicated admin/staff cookie before showing the prompt.
      await client.auth.signOut({ scope: "local" });

      if ((isAdmin(data.user) || isStaff(data.user)) && data.session) {
        const adminClient = await createAdminSessionClient();
        if (adminClient) {
          const { error: sessionError } = await adminClient.auth.setSession({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
          });
          if (!sessionError) {
            const account = isAdmin(data.user) ? "administrator" : "staff";
            return NextResponse.redirect(new URL(`/login?account=${account}`, url.origin));
          }
          console.error("[auth] could not transfer Google privileged login:", sessionError.message);
          await adminClient.auth.signOut({ scope: "local" });
        }
      }

      return NextResponse.redirect(new URL("/login?confirmation=failed", url.origin));
    }

    if (!error && data.user) {
      const customer = await getOrCreateCustomer(data.user);
      const location = customer ? await getCustomerDefaultLocation(customer.id) : null;
      const destination =
        customer && !location ? `/location?next=${encodeURIComponent(next)}` : next;
      return NextResponse.redirect(new URL(destination, url.origin));
    }

    if (data.user && isAdminOrStaff(data.user)) {
      await client.auth.signOut({ scope: "local" });
      const adminClient = await createAdminSessionClient();
      await adminClient?.auth.signOut({ scope: "local" });
    }
  }

  return NextResponse.redirect(new URL("/login?confirmation=failed", url.origin));
}
