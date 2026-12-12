import "server-only";

import { cookies } from "next/headers";
import { SESSION_COOKIES, type SessionArea } from "@/lib/auth/session";

/**
 * Remove only the local cookie storage for one Supabase auth area without
 * calling Auth signOut. This is required when transferring a valid session
 * between the customer and admin cookie namespaces: signOut would revoke the
 * refresh token before the receiving client can use it.
 */
export async function clearSessionCookies(area: SessionArea): Promise<void> {
  const cookieStore = await cookies();
  const cookieName = SESSION_COOKIES[area];
  const names = cookieStore
    .getAll()
    .filter(({ name }) => name === cookieName || name.startsWith(`${cookieName}.`))
    .map(({ name }) => name);

  for (const name of names) {
    cookieStore.delete(name);
  }
}
