import { NextResponse } from "next/server";
import { createClient, createAdminSessionClient } from "@/lib/supabase/server";
import { getPrivilegedAccountForUser } from "@/lib/auth/privileged-account";
import { clearSessionCookies } from "@/lib/auth/clear-session-cookies";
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
      const privilegedAccount = !error && data.user
        ? await getPrivilegedAccountForUser(data.user)
        : null;

      if (!error && data.user && privilegedAccount?.active) {
        return NextResponse.redirect(
          new URL(
            adminDestination(
              url.searchParams.get("next"),
              privilegedAccount.accountType === "staff",
            ),
            url.origin,
          ),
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

    if (!error && data.user) {
      // Recheck the signed-in Google identity against Supabase Auth's canonical
      // record. Do not rely only on role metadata in the OAuth callback payload.
      const privilegedAccount = await getPrivilegedAccountForUser(data.user);

      if (privilegedAccount) {
        // A privileged identity must never be left in the customer session.
        // Do not sign out before transferring: Supabase local sign-out revokes
        // the refresh token that the admin client still needs to establish.
        if (!privilegedAccount.active) {
          await client.auth.signOut({ scope: "local" });
          const adminClient = await createAdminSessionClient();
          await adminClient?.auth.signOut({ scope: "local" });
          return NextResponse.redirect(new URL("/login?account=staff-disabled", url.origin));
        }

        if (data.session) {
          const adminClient = await createAdminSessionClient();
          if (adminClient) {
            const { error: sessionError } = await adminClient.auth.setSession({
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            });
            if (!sessionError) {
              await clearSessionCookies("customer");
              const account = privilegedAccount.accountType;
              return NextResponse.redirect(new URL(`/login?account=${account}`, url.origin));
            }
            console.error("[auth] could not transfer Google privileged login:", sessionError.message);
            await adminClient.auth.signOut({ scope: "local" });
          }
        }

        await client.auth.signOut({ scope: "local" });
        return NextResponse.redirect(new URL("/login?confirmation=failed", url.origin));
      }

      const customer = await getOrCreateCustomer(data.user);
      const location = customer ? await getCustomerDefaultLocation(customer.id) : null;
      const destination =
        customer && !location ? `/location?next=${encodeURIComponent(next)}` : next;
      return NextResponse.redirect(new URL(destination, url.origin));
    }

    if (data.user) {
      const privilegedAccount = await getPrivilegedAccountForUser(data.user);
      if (privilegedAccount) {
        await client.auth.signOut({ scope: "local" });
        const adminClient = await createAdminSessionClient();
        await adminClient?.auth.signOut({ scope: "local" });
      }
    }
  }

  return NextResponse.redirect(new URL("/login?confirmation=failed", url.origin));
}
