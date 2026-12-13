import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "./config";
import { SESSION_COOKIES } from "@/lib/auth/session";
import { isAdmin, isStaff } from "@/lib/auth/roles";

function safeCheckInNext(value: string | null) {
  return value &&
    value.startsWith("/admin/event-check-in/") &&
    !value.startsWith("//") &&
    !value.includes("\\")
    ? value
    : null;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = getSupabaseConfig();
  if (!config) return response;

  const path = request.nextUrl.pathname;
  const adminPage = path === "/admin" || path.startsWith("/admin/");
  const adminArea = adminPage || path.startsWith("/api/admin/");
  const client = createServerClient(config.url, config.anonKey, {
    cookieOptions: { name: SESSION_COOKIES[adminArea ? "admin" : "customer"] },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await client.auth.getUser();

  const go = (url: URL) => {
    const result = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => result.cookies.set(cookie));
    return result;
  };

  const authPage = path === "/admin/login" || path === "/admin/reset-password";
  const administrator = isAdmin(user);
  const staff = isStaff(user);
  const staffAllowedPath =
    path === "/admin" ||
    path === "/admin/dashboard" ||
    path.startsWith("/admin/dashboard/") ||
    path === "/admin/orders" ||
    path.startsWith("/admin/orders/") ||
    path === "/admin/products" ||
    path.startsWith("/admin/products/") ||
    path === "/admin/events" ||
    path.startsWith("/admin/events/") ||
    path === "/admin/registrations" ||
    path.startsWith("/admin/registrations/") ||
    path === "/admin/messages" ||
    path.startsWith("/admin/messages/") ||
    path.startsWith("/admin/event-check-in/");

  if (adminPage && !authPage) {
    if (!administrator && !staff) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.search = "";
      url.searchParams.set("next", path + request.nextUrl.search);
      return go(url);
    }

    if (staff && !administrator && !staffAllowedPath) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/dashboard";
      url.search = "";
      return go(url);
    }
  }

  if (path === "/admin/login" && (administrator || staff)) {
    const checkInNext = safeCheckInNext(request.nextUrl.searchParams.get("next"));
    const url = request.nextUrl.clone();
    url.pathname = checkInNext ?? (staff && !administrator ? "/admin/dashboard" : "/admin");
    url.search = "";
    return go(url);
  }

  return response;
}
