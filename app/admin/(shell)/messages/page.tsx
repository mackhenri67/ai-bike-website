import AdminMessages from "@/components/chat/AdminMessages";
import { getChatAwaySettings } from "@/lib/data/admin/chat-away";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages | LNR Cycle Center" };

export default async function MessagesPage() {
  const awayMessage = await getChatAwaySettings();
  return (
    <AdminMessages
      initialAwaySettings={awayMessage.data}
      awaySettingsError={awayMessage.error}
    />
  );
}
