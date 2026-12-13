import { getAdminClient } from "@/lib/supabase/admin";
import { chatActor, chatCursor, chatRequest, chatRpc, postChat } from "@/lib/chat/server";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function GET(request: Request) {
  return chatRequest(async () => {
    const user = await chatActor(false);
    const result = await chatRpc("lnr_chat_thread", { p_user: user.id, p_admin: false, p_conversation: null, p_before: chatCursor(new URL(request.url).searchParams.get("before")) });
    if (!result?.conversation_id) return { ...result, human_support_requested_at: null };
    const client = getAdminClient();
    if (!client) return { ...result, human_support_requested_at: null };
    const { data, error } = await client.from("chat_conversations")
      .select("human_support_requested_at").eq("id", result.conversation_id).maybeSingle();
    if (error) {
      console.error("[chat] Could not read customer handoff state:", error.code);
      return { ...result, human_support_requested_at: null };
    }
    return { ...result, human_support_requested_at: data?.human_support_requested_at ?? null };
  });
}
export function POST(request: Request) { return chatRequest(() => postChat(request, false, null)); }
