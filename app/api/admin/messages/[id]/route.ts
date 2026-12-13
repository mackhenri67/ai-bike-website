import { getAdminClient } from "@/lib/supabase/admin";
import { chatActor, chatAdminActor, chatOrigin, ChatError, chatCursor, chatRequest, chatRpc, chatUuid, postChat } from "@/lib/chat/server";
import { recordStaffActivity } from "@/lib/admin/staff-activity";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export function GET(request: Request, context: Context) {
  return chatRequest(async () => {
    const user = await chatActor(true);
    const conversationId = chatUuid((await context.params).id);
    const result = await chatRpc("lnr_chat_thread", { p_user: user.id, p_admin: true, p_conversation: conversationId, p_before: chatCursor(new URL(request.url).searchParams.get("before")) });
    const client = getAdminClient();
    if (!client) return { ...result, human_support_requested_at: null };
    const { data, error } = await client.from("chat_conversations")
      .select("human_support_requested_at").eq("id", conversationId).maybeSingle();
    if (error) {
      console.error("[chat] Could not read admin handoff state:", error.code);
      return { ...result, human_support_requested_at: null };
    }
    return { ...result, human_support_requested_at: data?.human_support_requested_at ?? null };
  });
}
export function POST(request: Request, context: Context) {
  return chatRequest(async () => {
    const user = await chatActor(true);
    const conversationId = chatUuid((await context.params).id);
    const result = await postChat(request, true, conversationId);
    await recordStaffActivity(user, {
      action: "message_sent",
      description: "Sent a message in the Messages workspace",
      entityType: "conversation",
      entityId: conversationId,
      entityLabel: `Conversation ${conversationId.slice(0, 8)}`,
    });
    return result;
  });
}


export function DELETE(request: Request, context: Context) {
 return chatRequest(async () => {
  const user = await chatActor(true);
  chatOrigin(request);
  const id = chatUuid((await context.params).id);
  await chatRpc("lnr_chat_delete_conversation", { p_user: user.id, p_conversation: id });
  const client = getAdminClient();
  if (!client) throw new ChatError("Messaging is temporarily unavailable.", 503);
  // Durable queue keeps failed Storage cleanups available for later retries.
  // A subsequent deletion retries the oldest outstanding files as well.
  const {data: files, error: queueError, count} = await client.from("chat_image_cleanup").select("object_path",{count:"exact"}).order("created_at").limit(100);
  let cleanupPending = !!queueError || (count ?? 0) > (files?.length ?? 0);
  if (files?.length) {
   const paths = files.map(file => file.object_path as string);
   const {error} = await client.storage.from("chat-images").remove(paths);
   if (!error) {
    const result = await client.from("chat_image_cleanup").delete().in("object_path", paths);
    cleanupPending = cleanupPending || !!result.error;
   } else cleanupPending = true;
  }
  return {ok:true, cleanupPending};
 });
}
