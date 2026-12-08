import AdminMessages from "@/components/chat/AdminMessages";
import { getChatAwaySettings } from "@/lib/data/admin/chat-away";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isStaff } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages | LNR Cycle Center" };

export default async function MessagesPage() {
  const [awayMessage, user] = await Promise.all([
    getChatAwaySettings(),
    requireAdminOrStaff(),
  ]);
  return (
    <AdminMessages
      initialAwaySettings={awayMessage.data}
      awaySettingsError={awayMessage.error}
      canDeleteConversations={!isStaff(user)}
    />
  );
}
