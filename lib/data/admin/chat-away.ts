import "server-only";
import { getAdminClient } from "@/lib/supabase/admin";

export type ChatAwaySettings = {
  enabled: boolean;
  message: string;
  startTime: string;
  endTime: string;
};

export const DEFAULT_CHAT_AWAY_SETTINGS: ChatAwaySettings = {
  enabled: false,
  message:
    "Thanks for contacting LNR Cycle Center. We are currently away and will reply as soon as we are available.",
  startTime: "18:00",
  endTime: "08:00",
};

export async function getChatAwaySettings(): Promise<{
  data: ChatAwaySettings;
  error: string | null;
}> {
  const client = getAdminClient();
  if (!client) {
    return {
      data: DEFAULT_CHAT_AWAY_SETTINGS,
      error: "Away message settings are unavailable because the admin database connection is not configured.",
    };
  }

  const { data, error } = await client
    .from("shop_settings")
    .select("away_message_enabled,away_message,away_start_time,away_end_time")
    .eq("id", true)
    .maybeSingle();

  if (error || !data) {
    return {
      data: DEFAULT_CHAT_AWAY_SETTINGS,
      error: "Away message settings could not be loaded. Apply migration 0037_chat_away_message.sql, then refresh this page.",
    };
  }

  return {
    data: {
      enabled: Boolean(data.away_message_enabled),
      message: String(data.away_message ?? ""),
      startTime: String(data.away_start_time ?? "18:00").slice(0, 5),
      endTime: String(data.away_end_time ?? "08:00").slice(0, 5),
    },
    error: null,
  };
}
