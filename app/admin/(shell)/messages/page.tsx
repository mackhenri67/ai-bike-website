import AdminMessages from "@/components/chat/AdminMessages";
import { getChatAwaySettings } from "@/lib/data/admin/chat-away";
import { listAdminBuildReviews } from "@/lib/data/customer/build-reviews";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { isStaff } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages | LNR Cycle Center" };

export default async function MessagesPage() {
  const user = await requireAdminOrStaff();
  const [awayMessage, buildReviews] = await Promise.all([
    getChatAwaySettings(),
    listAdminBuildReviews(),
  ]);
  return (
    <AdminMessages
      initialAwaySettings={awayMessage.data}
      awaySettingsError={awayMessage.error}
      canDeleteConversations={!isStaff(user)}
      initialBuildReviews={buildReviews}
    />
  );
}
