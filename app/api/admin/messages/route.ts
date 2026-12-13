import { getAdminClient } from "@/lib/supabase/admin";
import { chatActor, chatRequest, chatRpc, chatUuid } from "@/lib/chat/server";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function GET(request: Request) {
  return chatRequest(async () => {
    const user = await chatActor(true);
    const params = new URL(request.url).searchParams;
    const beforeId = params.get("before_id");
    const result = await chatRpc("lnr_chat_inbox", {
      p_user: user.id, p_query: (params.get("q") ?? "").slice(0, 80), p_summary: params.get("summary") === "1",
      p_before_time: beforeId ? params.get("before_time") : null, p_before_id: beforeId ? chatUuid(beforeId) : null,
    });
    if (!Array.isArray(result?.conversations) || result.conversations.length === 0) return result;
    const client = getAdminClient();
    if (!client) return result;
    const ids = result.conversations.map((item: { id: string }) => item.id);
    const { data, error } = await client.from("chat_conversations")
      .select("id,human_support_requested_at").in("id", ids);
    if (error) {
      console.error("[chat] Could not read inbox handoff states:", error.code);
      return result;
    }
    const states = new Map((data ?? []).map(item => [item.id, item.human_support_requested_at]));
    return {
      ...result,
      conversations: result.conversations.map((item: { id: string }) => ({
        ...item, human_support_requested_at: states.get(item.id) ?? null,
      })),
    };
  });
}
