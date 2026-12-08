import "server-only";

import type { User } from "@supabase/supabase-js";
import { isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";

export type StaffActivityInput = {
  action: string;
  description: string;
  entityType?: string | null;
  entityId?: string | null;
  entityLabel?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
};

/**
 * Persist successful staff actions using the service role. This is deliberately
 * best-effort: audit storage trouble must never prevent an operational action
 * (such as approving a payment) from succeeding.
 */
export async function recordStaffActivity(
  user: User,
  activity: StaffActivityInput,
): Promise<void> {
  if (!isStaff(user)) return;

  try {
    const admin = getAdminClient();
    if (!admin) return;

    const metadata = activity.metadata ?? {};
    const { error } = await admin.from("admin_staff_activity").insert({
      actor_id: user.id,
      actor_name: String(
        user.user_metadata?.staff_display_name ??
        user.user_metadata?.full_name ??
        user.email ??
        "Store Staff"
      ).slice(0, 120),
      actor_email: user.email ?? null,
      actor_role: "staff",
      action: activity.action.slice(0, 80),
      description: activity.description.slice(0, 240),
      entity_type: activity.entityType?.slice(0, 60) ?? null,
      entity_id: activity.entityId?.slice(0, 120) ?? null,
      entity_label: activity.entityLabel?.slice(0, 160) ?? null,
      metadata,
    });

    if (error) {
      console.error("[staff-activity] Could not write activity record:", error.message);
    }
  } catch (error) {
    console.error("[staff-activity] Activity logging failed:", error);
  }
}
