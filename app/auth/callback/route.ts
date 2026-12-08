import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/auth/roles";
import { sanitizeNext } from "@/lib/navigation";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { getCustomerDefaultLocation } from "@/lib/data/customer/locations";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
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
