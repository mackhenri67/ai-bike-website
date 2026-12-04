"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_CHAT_AWAY_SETTINGS } from "@/lib/data/admin/chat-away";

export type AwayMessageSettingsState = {
  error: string | null;
  saved: boolean;
};

const DEFAULT_STATE: AwayMessageSettingsState = { error: null, saved: false };

function parseTime(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return value;
}

export async function saveChatAwaySettings(
  _previous: AwayMessageSettingsState,
  form: FormData,
): Promise<AwayMessageSettingsState> {
  const admin = await requireAdmin();
  const enabled = form.get("enabled") === "on";
  const message = String(form.get("message") ?? "").trim();
  const startTime = parseTime(form.get("start_time"));
  const endTime = parseTime(form.get("end_time"));

  if (!startTime || !endTime) {
    return { saved: false, error: "Choose a valid start time and end time." };
  }
  if (message.length > 1000) {
    return { saved: false, error: "The away message must be 1000 characters or fewer." };
  }
  if (enabled && !message) {
    return { saved: false, error: "Enter the message customers should receive." };
  }
  if (enabled && startTime === endTime) {
    return { saved: false, error: "The start and end times must be different." };
  }

  const client = getAdminClient();
  if (!client) {
    return { saved: false, error: "The shop backend is unavailable. Please try again." };
  }

  const { error } = await client.rpc("lnr_set_chat_away_message_settings", {
    p_admin: admin.id,
    p_enabled: enabled,
    p_message: message || DEFAULT_CHAT_AWAY_SETTINGS.message,
    p_start_time: startTime,
    p_end_time: endTime,
  });

  if (error) {
    return {
      saved: false,
      error: error.code === "P0001"
        ? error.message
        : "Away message settings could not be saved. Apply migration 0037_chat_away_message.sql and try again.",
    };
  }

  revalidatePath("/admin/settings");
  revalidatePath("/admin/messages");
  return { saved: true, error: null };
}
