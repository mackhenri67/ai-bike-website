"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireAdminOrStaff } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { toFriendlyDbError } from "@/lib/data/admin/errors";
import { deleteEvent, updateEventStatus, upsertEvent } from "@/lib/data/admin/events";
import type { EventInput, EventStatus } from "@/lib/data/types";
import { recordStaffActivity } from "@/lib/admin/staff-activity";

export async function saveEventAction(input: EventInput): Promise<{ error: string | null }> {
  await requireAdmin();
  if (!input.title.trim()) return { error: "Event title is required." };
  if (typeof input.category !== "string" || !input.category.trim() || input.category.trim().length > 80) {
    return { error: "Enter a valid event discipline (maximum 80 characters)." };
  }
  if (!Array.isArray(input.registration_categories) || input.registration_categories.length < 1 || input.registration_categories.length > 20) {
    return { error: "Add at least one registration category (maximum 20)." };
  }
  const seen = new Set<string>();
  for (const item of input.registration_categories) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    const price = Number(item?.price);
    if (!name || name.length > 80) return { error: "Each registration category needs a name (maximum 80 characters)." };
    if (seen.has(name.toLowerCase())) return { error: "Registration category names must be unique." };
    if (!Number.isFinite(price) || price < 0 || price > 10000000) return { error: `Enter a valid fee for ${name}.` };
    seen.add(name.toLowerCase());
  }
  const earlyBirdEnabled = input.early_bird_enabled === true;
  const earlyBirdLimit = input.early_bird_registration_limit ?? null;
  const earlyBirdDeadline = input.early_bird_deadline ?? null;
  if (earlyBirdEnabled) {
    if (earlyBirdLimit === null && !earlyBirdDeadline) return { error: "Set a registration limit, an end date and time, or both for the early-bird offer." };
    if (earlyBirdLimit !== null && (!Number.isInteger(earlyBirdLimit) || earlyBirdLimit < 1)) return { error: "The early-bird registration limit must be a whole number greater than zero." };
    if (earlyBirdDeadline !== null && !Number.isFinite(Date.parse(earlyBirdDeadline))) return { error: "Enter a valid early-bird end date and time." };
    let hasDiscountedCategory = false;
    for (const item of input.registration_categories) {
      if (item.early_bird_price === undefined || item.early_bird_price === null) continue;
      const earlyPrice = Number(item.early_bird_price);
      const regularPrice = Number(item.price);
      if (!Number.isFinite(earlyPrice) || earlyPrice < 0 || earlyPrice >= regularPrice) return { error: `The early-bird fee for ${item.name} must be lower than its regular fee.` };
      hasDiscountedCategory = true;
    }
    if (!hasDiscountedCategory) return { error: "Enter an early-bird fee for at least one registration category." };
  }
  if (input.price < 0) return { error: "Price cannot be negative." };
  if (input.capacity < 0) return { error: "Capacity cannot be negative." };

  const result = await upsertEvent({
    id: input.id ?? null,
    eventCode: input.event_code ?? null,
    title: input.title,
    slug: input.slug,
    category: input.category.trim(),
    description: input.description,
    eventDate: input.event_date,
    endDate: null,
    location: input.location,
    bannerImageUrl: input.banner_image_url,
    price: Number(input.registration_categories[0].price),
    registrationCategories: input.registration_categories.map((item) => ({ name: item.name.trim(), price: Number(item.price), early_bird_price: item.early_bird_price ?? null })),
    earlyBirdEnabled,
    earlyBirdRegistrationLimit: earlyBirdLimit,
    earlyBirdDeadline,
    capacity: input.capacity,
    organizer: input.organizer,
    status: input.status,
  });
  if (result.error || !result.data) return { error: result.error ?? "Failed to save the event." };

  revalidatePath("/admin/events");
  revalidatePath("/admin/dashboard");
  revalidatePath("/events");
  revalidatePath(`/events/${result.data.slug}`);
  revalidatePath("/my-events");
  return { error: null };
}

export async function deleteEventAction(id: string): Promise<{ error: string | null }> {
  await requireAdmin();
  const result = await deleteEvent(id);
  if (result.error) return { error: result.error };
  revalidatePath("/admin/events"); revalidatePath("/admin/dashboard"); revalidatePath("/events");
  return { error: null };
}

const VALID_STATUS: EventStatus[] = ["draft", "published", "cancelled"];
export async function updateEventStatusAction(id: string, status: EventStatus): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();
  if (!VALID_STATUS.includes(status)) return { error: "Invalid event status." };
  const result = await updateEventStatus(id, status);
  if (result.error) return { error: result.error };
  await recordStaffActivity(user, {
    action: "event_status_changed",
    description: `Changed event status to ${status}`,
    entityType: "event",
    entityId: id,
    entityLabel: `Event ${id.slice(0, 8)}`,
    metadata: { status },
  });
  revalidatePath("/admin/events"); revalidatePath("/admin/dashboard"); revalidatePath("/events");
  revalidatePath(`/events/${result.data?.slug ?? ""}`);
  return { error: null };
}


export async function publishEventAnnouncementAction(
  eventId: string,
  title: string,
  message: string,
): Promise<{ error: string | null; recipientCount: number }> {
  const adminUser = await requireAdminOrStaff();
  const normalizedTitle = typeof title === "string" ? title.trim() : "";
  const normalizedMessage = typeof message === "string" ? message.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) {
    return { error: "Select a valid event.", recipientCount: 0 };
  }
  if (normalizedTitle.length < 3 || normalizedTitle.length > 120) {
    return { error: "Announcement titles must be between 3 and 120 characters.", recipientCount: 0 };
  }
  if (normalizedMessage.length < 5 || normalizedMessage.length > 2000) {
    return { error: "Announcement messages must be between 5 and 2,000 characters.", recipientCount: 0 };
  }
  const client = getAdminClient();
  if (!client) return { error: "Announcements are temporarily unavailable. Please try again.", recipientCount: 0 };
  const { data, error } = await client.rpc("lnr_publish_event_announcement", {
    p_event: eventId,
    p_admin: adminUser.id,
    p_title: normalizedTitle,
    p_message: normalizedMessage,
  });
  if (error) return { error: toFriendlyDbError(error), recipientCount: 0 };
  const result = data && typeof data === "object" ? data as Record<string, unknown> : {};
  const recipientCount = Number(result.recipient_count ?? 0);
  await recordStaffActivity(adminUser, {
    action: "event_announcement_published",
    description: `Published event announcement: ${normalizedTitle}`,
    entityType: "event",
    entityId: eventId,
    entityLabel: `Event ${eventId.slice(0, 8)}`,
    metadata: { recipientCount },
  });
  revalidatePath("/admin/events");
  revalidatePath("/profile");
  revalidatePath("/my-events");
  return { error: null, recipientCount: Number.isFinite(recipientCount) ? recipientCount : 0 };
}
