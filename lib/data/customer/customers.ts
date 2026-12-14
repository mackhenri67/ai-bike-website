import "server-only";
import { isAdminOrStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { User } from "@supabase/supabase-js";
import { type CustomerRow, type QueryResult } from "@/lib/data/types";
import {
  missingServiceRoleMessage,
  toFriendlyDbError,
} from "@/lib/data/admin/errors";

export async function getCustomerByAuthUserId(
  authUserId: string,
): Promise<CustomerRow | null> {
  const supabase = await createClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (error || !data) return null;
  return data as CustomerRow;
}

/** Create customer directory rows only for actual customer identities. */
export async function getOrCreateCustomer(
  user: User,
): Promise<CustomerRow | null> {
  if (isAdminOrStaff(user)) return null;
  const admin = getAdminClient();
  if (!admin) return null;

  const { data: existing } = await admin
    .from("customers")
    .select("*")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (existing) return existing as CustomerRow;

  const fullName = String(
    user.user_metadata?.full_name ?? user.email?.split("@")[0] ?? "Customer",
  ).trim();
  const phone = user.user_metadata?.phone
    ? String(user.user_metadata.phone).trim() || null
    : null;

  const { data: created, error } = await admin
    .from("customers")
    .insert({
      auth_user_id: user.id,
      full_name: fullName,
      delivery_recipient_name: fullName,
      email: user.email ?? null,
      phone,
    })
    .select()
    .single();

  if (error || !created) return null;
  return created as CustomerRow;
}

export async function updateCustomerProfile(
  customerId: string,
  input: { full_name: string; phone: string | null; delivery_recipient_name?: string | null },
): Promise<QueryResult<null>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  const { error } = await admin
    .from("customers")
    .update({
      full_name: input.full_name.trim(),
      phone: input.phone?.trim() || null,
      ...(input.delivery_recipient_name !== undefined
        ? { delivery_recipient_name: input.delivery_recipient_name?.trim() || null }
        : {}),
    })
    .eq("id", customerId);

  if (error) return { data: null, error: toFriendlyDbError(error) };
  return { data: null, error: null };
}
