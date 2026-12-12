import "server-only";
import { NextResponse } from "next/server";
import { getUser, getAdminUser } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { isAdmin, isAdminOrStaff, isStaff } from "@/lib/auth/roles";

export class ReturnError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export const noStore = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

export function returnClient() {
  const client = getAdminClient();
  if (!client) throw new ReturnError("The shop service is unavailable.", 503);
  return client;
}

export async function returnActor(admin = false) {
  const user = admin ? await getAdminUser() : await getUser();
  if (!user) throw new ReturnError("Please sign in again.", 401);
  if (admin && !isAdmin(user)) throw new ReturnError("Administrator access required.", 403);
  if (!admin && isAdminOrStaff(user)) throw new ReturnError("Use a customer account.", 403);

  let customerId: string | null = null;
  if (!admin) {
    const { data, error } = await returnClient()
      .from("customers")
      .select("id,status")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    if (error) throw new ReturnError("Customer account could not be checked.", 503);
    if (!data || data.status !== "active") throw new ReturnError("An active customer account is required.", 403);
    customerId = data.id;
  }
  return { user, customerId };
}

/** Administrator-only actor for return/refund decisions and receipt uploads. */
export async function returnAdminActor() {
  const user = await getAdminUser();
  if (!user) throw new ReturnError("Please sign in again.", 401);
  if (!isAdmin(user)) throw new ReturnError("Administrator access required.", 403);
  return { user, customerId: null };
}

/** Read access for administrators and active staff. */
export async function returnAdminOrStaffActor() {
  const user = await getAdminUser();
  if (!user) throw new ReturnError("Please sign in again.", 401);
  if (!isAdmin(user) && !isStaff(user)) {
    throw new ReturnError("Administrator or active staff access required.", 403);
  }
  return { user, customerId: null };
}

export function returnUuid(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new ReturnError("Invalid return reference.");
  }
  return value;
}

export async function returnBody(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new ReturnError("Request not allowed.", 403);
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new ReturnError("Send JSON data.", 415);
  }
  const text = await request.text();
  if (text.length > 16000) throw new ReturnError("The request is too large.", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ReturnError("Invalid request data.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ReturnError("Invalid request data.");
  }
  return body as Record<string, unknown>;
}

export async function returnRpc(name: string, params: Record<string, unknown>) {
  const { data, error } = await returnClient().rpc(name, params);
  if (error) {
    if (["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code)) {
      throw new ReturnError(
        name === "lnr_record_store_sale"
          ? "In-store sales are not set up yet. Apply migration 0025_store_sales_and_build_returns.sql."
          : "Returns are not set up yet. Apply migration 0024.",
        503,
      );
    }
    if (error.code === "P0001") throw new ReturnError(error.message);
    if (error.code === "23505") throw new ReturnError("This item already has an active return/refund request.", 409);
    throw new ReturnError("The return request could not be saved. Please try again.", 500);
  }
  return data;
}

export async function returnHttp(work: () => Promise<unknown>) {
  try {
    const data = await work();
    return data instanceof Response ? data : NextResponse.json(data, { headers: noStore });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof ReturnError ? error.message : "The return service is unavailable. Please try again." },
      { status: error instanceof ReturnError ? error.status : 500, headers: noStore },
    );
  }
}
