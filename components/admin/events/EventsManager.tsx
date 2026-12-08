"use client";

import RecordPreviewButton from "@/components/admin/RecordPreviewButton";
import { useMemo, useRef, useState, type ChangeEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getAdminBrowserClient } from "@/lib/supabase/client";
import { deleteEventAction, publishEventAnnouncementAction, saveEventAction } from "@/app/admin/(shell)/events/actions";
import type { EventInput, EventRow, EventStatus } from "@/lib/data/types";
import styles from "./EventsManager.module.css";
import { CloseIcon, ImageIcon, PencilIcon, PlusIcon, TrashIcon } from "./icons";

type RegistrationCategoryForm = { name: string; price: string; earlyBirdPrice: string };
type EventForm = {
  title: string;
  slug: string;
  category: string;
  customDiscipline: string;
  description: string;
  location: string;
  organizer: string;
  eventDate: string;
  price: string;
  earlyBirdEnabled: boolean;
  earlyBirdRegistrationLimit: string;
  earlyBirdDeadline: string;
  capacity: string;
  bannerImageUrl: string;
  status: EventStatus;
  registrationCategories: RegistrationCategoryForm[];
};
type ModalState = { mode: "add" } | { mode: "edit"; event: EventRow } | null;
type EventSortOption = "date-asc" | "date-desc" | "name-asc" | "signups-desc" | "signups-asc";
const EVENT_SORT_OPTIONS: { value: EventSortOption; label: string }[] = [
  { value: "date-asc", label: "Date: Soonest first" },
  { value: "date-desc", label: "Date: Latest first" },
  { value: "name-asc", label: "Name: A to Z" },
  { value: "signups-desc", label: "Sign ups: High to low" },
  { value: "signups-asc", label: "Sign ups: Low to high" },
];
type EventsManagerProps = { embedded?: boolean; initialEvents: EventRow[]; error?: string | null; canManageEvents?: boolean };

const EMPTY_FORM: EventForm = {
  title: "", slug: "", category: "Fun Ride", customDiscipline: "", description: "", location: "",
  organizer: "", eventDate: "", price: "0", capacity: "0", bannerImageUrl: "",
  status: "draft", earlyBirdEnabled: false, earlyBirdRegistrationLimit: "", earlyBirdDeadline: "", registrationCategories: [{ name: "General Admission", price: "0", earlyBirdPrice: "" }],
};
const STATUS_BADGE_CLASS: Record<EventStatus, string> = {
  draft: "badgeDraft", published: "badgePublished", cancelled: "badgeCancelled",
};
const CATEGORIES = ["Fun Ride", "Race", "Charity Ride", "Workshop", "Meetup"];
function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-{2,}/g, "-");
}
function formatPeso(value: number): string { return `₱${value.toLocaleString("en-US")}`; }
function formatEventDate(value: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function EventsManager({ initialEvents, embedded = false, error: initialError, canManageEvents = true }: EventsManagerProps) {
  const [deletedEventIds, setDeletedEventIds] = useState<ReadonlySet<string>>(() => new Set());
  const [modal, setModal] = useState<ModalState>(null);
  const [pendingDelete, setPendingDelete] = useState<EventRow | null>(null);
  const [form, setForm] = useState<EventForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcementEvent, setAnnouncementEvent] = useState<EventRow | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [disciplineFilter, setDisciplineFilter] = useState("all");
  const [sortBy, setSortBy] = useState<EventSortOption>("date-asc");
  const [announcementTitle, setAnnouncementTitle] = useState("Event update");
  const [announcementMessage, setAnnouncementMessage] = useState("");
  const [announcementError, setAnnouncementError] = useState<string | null>(null);
  const [announcementSuccess, setAnnouncementSuccess] = useState<string | null>(null);
  const [sendingAnnouncement, setSendingAnnouncement] = useState(false);
  const slugEdited = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const error = actionError ?? initialError ?? null;
  const disciplines = useMemo(
    () => Array.from(new Set(initialEvents.map((event) => event.category).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [initialEvents],
  );
  const visibleEvents = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const filtered = initialEvents.filter((event) => {
      if (deletedEventIds.has(event.id)) return false;
      if (statusFilter !== "all" && event.status !== statusFilter) return false;
      if (disciplineFilter !== "all" && event.category !== disciplineFilter) return false;
      if (!query) return true;
      return [event.title, event.location, event.category, event.slug]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .includes(query);
    });
    return filtered.sort((a, b) => {
      switch (sortBy) {
        case "date-desc": return b.event_date.localeCompare(a.event_date);
        case "name-asc": return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
        case "signups-desc": return Number(b.slots_booked) - Number(a.slots_booked);
        case "signups-asc": return Number(a.slots_booked) - Number(b.slots_booked);
        default: return a.event_date.localeCompare(b.event_date);
      }
    });
  }, [initialEvents, deletedEventIds, searchQuery, statusFilter, disciplineFilter, sortBy]);
  const updateField = <K extends keyof EventForm>(key: K, value: EventForm[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const handleTitleChange = (value: string) => setForm((prev) => ({ ...prev, title: value, slug: slugEdited.current ? prev.slug : slugify(value) }));

  const openAdd = () => {
    slugEdited.current = false;
    setForm(EMPTY_FORM);
    setFormError(null);
    setModal({ mode: "add" });
  };
  const openEdit = (event: EventRow) => {
    slugEdited.current = true;
    const categories = (event.registration_categories ?? []).map((item) => ({ name: item.name, price: String(item.price), earlyBirdPrice: item.early_bird_price == null ? "" : String(item.early_bird_price) }));
    const isCustomDiscipline = !CATEGORIES.includes(event.category);
    setForm({
      title: event.title, slug: event.slug, category: isCustomDiscipline ? "__custom__" : event.category,
      customDiscipline: isCustomDiscipline ? event.category : "", description: event.description ?? "",
      location: event.location, organizer: event.organizer ?? "", eventDate: event.event_date,
      price: String(event.price ?? 0), earlyBirdEnabled: Boolean(event.early_bird_enabled), earlyBirdRegistrationLimit: event.early_bird_registration_limit == null ? "" : String(event.early_bird_registration_limit), earlyBirdDeadline: toDateTimeLocal(event.early_bird_deadline), capacity: String(event.capacity ?? 0),
      bannerImageUrl: event.banner_image_url ?? "", status: event.status,
      registrationCategories: categories.length ? categories : [{ name: "General Admission", price: String(event.price ?? 0), earlyBirdPrice: "" }]
    });
    setFormError(null);
    setModal({ mode: "edit", event });
  };
  const closeModal = () => { if (!saving) { setModal(null); setFormError(null); } };
  const updateRegistrationCategory = (index: number, key: keyof RegistrationCategoryForm, value: string) => {
    setForm((prev) => {
      const next = prev.registrationCategories.map((item, i) => i === index ? { ...item, [key]: value } : item);
      return { ...prev, registrationCategories: next, ...(index === 0 && key === "price" ? { price: value } : {}) };
    });
  };
  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setFormError(null);
    try {
      const supabase = getAdminBrowserClient();
      const path = `events/${Date.now()}-${file.name.replace(/\s+/g, "-")}`;
      const { error: uploadError } = await supabase.storage.from("images").upload(path, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data: { publicUrl } } = supabase.storage.from("images").getPublicUrl(path);
      updateField("bannerImageUrl", publicUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault(); setSaving(true); setFormError(null);
    const registrationCategories = form.registrationCategories.map((item) => ({ name: item.name.trim(), price: Number(item.price), early_bird_price: item.earlyBirdPrice.trim() === "" ? null : Number(item.earlyBirdPrice) }));
    const discipline = form.category === "__custom__" ? form.customDiscipline.trim() : form.category;
    if (!discipline) {
      setSaving(false);
      setFormError("Enter a name for the custom discipline.");
      return;
    }
    const payload: EventInput = {
      title: form.title.trim(), slug: form.slug.trim() || slugify(form.title), category: discipline,
      description: form.description.trim() || null, location: form.location.trim(), organizer: form.organizer.trim() || null,
      event_date: form.eventDate, price: registrationCategories[0]?.price ?? (Number(form.price) || 0),
      capacity: Number(form.capacity) || 0, banner_image_url: form.bannerImageUrl || null,
      status: form.status, registration_categories: registrationCategories,
      early_bird_enabled: form.earlyBirdEnabled,
      early_bird_registration_limit: form.earlyBirdRegistrationLimit.trim() ? Number(form.earlyBirdRegistrationLimit) : null,
      early_bird_deadline: form.earlyBirdDeadline ? new Date(form.earlyBirdDeadline).toISOString() : null,
    };
    if (modal?.mode === "edit") payload.id = modal.event.id;
    const result = await saveEventAction(payload);
    setSaving(false);
    if (result.error) { setFormError(result.error); return; }
    setModal(null); router.refresh();
  };
  const handleDelete = async (id: string) => {
    setDeletingId(id); setActionError(null);
    const result = await deleteEventAction(id);
    setDeletingId(null);
    if (result.error) { setActionError(result.error); setPendingDelete(null); return; }
    setDeletedEventIds((prev) => new Set(prev).add(id)); setPendingDelete(null); router.refresh();
  };

  const openAnnouncement = (event: EventRow) => {
    setAnnouncementEvent(event);
    setAnnouncementTitle("Event update");
    setAnnouncementMessage("");
    setAnnouncementError(null);
    setAnnouncementSuccess(null);
  };

  const closeAnnouncement = () => {
    if (sendingAnnouncement) return;
    setAnnouncementEvent(null);
    setAnnouncementError(null);
    setAnnouncementSuccess(null);
  };

  const handleAnnouncementSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!announcementEvent || sendingAnnouncement || announcementSuccess) return;
    setSendingAnnouncement(true);
    setAnnouncementError(null);
    const result = await publishEventAnnouncementAction(
      announcementEvent.id,
      announcementTitle,
      announcementMessage,
    );
    setSendingAnnouncement(false);
    if (result.error) {
      setAnnouncementError(result.error);
      return;
    }
    setAnnouncementSuccess(
      result.recipientCount > 0
        ? `Announcement sent to ${result.recipientCount.toLocaleString("en-PH")} registered participant(s).`
        : "Announcement saved. There are no active registrations to notify yet.",
    );
    router.refresh();
  };

  return <div className={styles.page}>
    <div className={styles.header}><div>{!embedded ? <h1 className={styles.title}>Events</h1> : null}<p className={styles.description}>Create rides, set slots, and manage sign ups.</p></div>
      {canManageEvents ? <button type="button" className={styles.addButton} onClick={openAdd}><PlusIcon size={16} />New event</button> : null}
    </div>
    {error ? <p className={styles.error}>{error}</p> : null}
    <div className={styles.card}>
      <div className={styles.toolbar} aria-label="Filter and search events">
        <label className={styles.filterWrap}>
          <span className={styles.visuallyHidden}>Filter by status</span>
          <select className={styles.filterSelect} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="cancelled">Closed</option>
          </select>
        </label>
        <label className={styles.filterWrap}>
          <span className={styles.visuallyHidden}>Filter by discipline</span>
          <select className={styles.filterSelect} value={disciplineFilter} onChange={(event) => setDisciplineFilter(event.target.value)}>
            <option value="all">All disciplines</option>
            {disciplines.map((discipline) => <option key={discipline} value={discipline}>{discipline}</option>)}
          </select>
        </label>
        <label className={styles.sortWrap}>
          <span className={styles.visuallyHidden}>Sort events</span>
          <select className={styles.sortSelect} value={sortBy} onChange={(event) => setSortBy(event.target.value as EventSortOption)}>
            {EVENT_SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>Sort by: {option.label}</option>)}
          </select>
        </label>
        <label className={styles.search}>
          <svg className={styles.searchIcon} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
          <span className={styles.visuallyHidden}>Search events</span>
          <input className={styles.searchInput} type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search events by name, location, or discipline..." />
        </label>
      </div>
      <div className={styles.tableScroll}><table className={styles.table}>
      <thead className={styles.tableHead}><tr><th className={styles.th}>Event</th><th className={styles.th}>City</th><th className={styles.th}>Date</th><th className={styles.th}>Sign ups</th><th className={styles.th}>Entry</th><th className={styles.th}>Status</th><th className={`${styles.th} ${styles.thRight}`}>Actions</th></tr></thead>
      <tbody className={styles.tableBody}>{visibleEvents.map((event) => <tr key={event.id} className={styles.row}>
        <td className={styles.td}><Link href={`/events/${event.slug}`} className={styles.eventName}>{event.title}</Link></td>
        <td className={styles.td}>{event.location}</td><td className={styles.td}><span className={styles.dateCell}>{formatEventDate(event.event_date)}</span></td>
        <td className={styles.td}><span className={styles.signupCount}>{event.slots_booked}</span><span className={styles.signupTotal}>/{event.capacity}</span></td>
        <td className={styles.td}>{event.price > 0 ? formatPeso(event.price) : "Free"}{event.early_bird_enabled ? <small className={styles.entryEarlyBird}>Early bird configured</small> : null}</td>
        <td className={styles.td}><span className={`${styles.badge} ${styles[STATUS_BADGE_CLASS[event.status]]}`}>{event.status === "cancelled" ? "closed" : event.status}</span></td>
        <td className={styles.td}><div className={styles.actions}><RecordPreviewButton kind="event" record={event} />
          <button type="button" className={styles.announceButton} onClick={() => openAnnouncement(event)} disabled={event.status !== "published"} aria-label={`Send announcement for ${event.title}`} title={event.status === "published" ? "Send event announcement" : "Publish this event before sending announcements"}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 11 18-5-5 17-4-7-9-5Z"/><path d="m12 16 4-8"/></svg></button>
          {canManageEvents ? <><button type="button" onClick={() => openEdit(event)} aria-label={`Edit ${event.title}`} className={`${styles.iconButton} ${styles.editButton}`}><PencilIcon size={16} /></button>
          <button type="button" onClick={() => setPendingDelete(event)} aria-label={`Delete ${event.title}`} className={`${styles.iconButton} ${styles.dangerButton}`}><TrashIcon size={16} /></button></> : null}
        </div></td>
      </tr>)}</tbody></table></div>
      {visibleEvents.length === 0 ? <p className={styles.empty}>{initialEvents.length === 0 ? "No events yet. Create your first ride to start taking sign ups." : "No events match your search or filters."}</p> : null}
    </div>
    {modal ? <div className={styles.overlay} role="dialog" aria-modal="true"><div className={styles.modal}>
      <div className={styles.modalHeader}><h2 className={styles.modalTitle}>{modal.mode === "edit" ? "Edit event" : "New event"}</h2><button type="button" className={styles.modalClose} onClick={closeModal} aria-label="Close"><CloseIcon size={20} /></button></div>
      <form className={styles.form} onSubmit={handleSave}>
        <label className={styles.label}><span>Event name</span><input className={styles.input} value={form.title} onChange={(e) => handleTitleChange(e.target.value)} placeholder="Sunday Family Fun Ride" required /></label>
        <div className={styles.formRow}>
          <label className={styles.label}><span>Slug</span><input className={styles.input} value={form.slug} onChange={(e) => { slugEdited.current = true; updateField("slug", e.target.value); }} placeholder="sunday-family-fun-ride" /></label>
          <label className={styles.label}><span>Discipline</span><select className={styles.input} value={form.category} onChange={(e) => updateField("category", e.target.value)}>{CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}<option value="__custom__">+ Add custom discipline</option></select></label>
        </div>
        {form.category === "__custom__" ? <label className={styles.label}><span>Custom discipline name</span><input className={styles.input} value={form.customDiscipline} onChange={(e) => updateField("customDiscipline", e.target.value)} placeholder="Enter your own discipline" maxLength={80} required /></label> : null}
        <label className={styles.label}><span>Description</span><textarea className={styles.textarea} value={form.description} onChange={(e) => updateField("description", e.target.value)} rows={3} /></label>
        <div className={styles.formRow}>
          <label className={styles.label}><span>Date</span><input type="datetime-local" className={styles.input} value={form.eventDate} onChange={(e) => updateField("eventDate", e.target.value)} required /></label>
          <label className={styles.label}><span>Location</span><input className={styles.input} value={form.location} onChange={(e) => updateField("location", e.target.value)} placeholder="Marikina City" required /></label>
        </div>
        <div className={styles.formRow}>
          <label className={styles.label}><span>Organizer</span><input className={styles.input} value={form.organizer} onChange={(e) => updateField("organizer", e.target.value)} placeholder="LnR Cycle Center" /></label>
          <label className={styles.label}><span>Status</span><select className={styles.input} value={form.status} onChange={(e) => updateField("status", e.target.value as EventStatus)}>{(["draft", "published", "cancelled"] as const).map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
        </div>
        <section className={styles.registrationCategories} aria-label="Registration categories and fees">
          <div className={styles.registrationCategoriesHeader}><div><strong>Registration categories &amp; fees</strong><p>These are the ticket options customers will choose when registering.</p></div>
            <button type="button" className={styles.addCategoryButton} onClick={() => updateField("registrationCategories", [...form.registrationCategories, { name: "", price: "0", earlyBirdPrice: "" }])}>+ Add category</button>
          </div>
          {form.registrationCategories.map((item, index) => <div className={styles.categoryRow} key={index}>
            <label className={styles.label}><span>Category name</span><input className={styles.input} value={item.name} onChange={(e) => updateRegistrationCategory(index, "name", e.target.value)} placeholder="e.g. Standard, VIP, Student" maxLength={80} required /></label>
            <label className={styles.label}><span>Regular fee (₱)</span><input type="number" min={0} step="0.01" className={styles.input} value={item.price} onChange={(e) => updateRegistrationCategory(index, "price", e.target.value)} required /></label>
            <label className={styles.label}><span>Early-bird fee (₱)</span><input type="number" min={0} step="0.01" className={styles.input} value={item.earlyBirdPrice} onChange={(e) => updateRegistrationCategory(index, "earlyBirdPrice", e.target.value)} placeholder="Optional" /></label>
            <button type="button" className={styles.removeCategoryButton} disabled={form.registrationCategories.length === 1} onClick={() => updateField("registrationCategories", form.registrationCategories.filter((_, i) => i !== index))} aria-label={`Remove ${item.name || "category"}`}>Remove</button>
          </div>)}
        </section>
        <section className={styles.earlyBirdSection} aria-label="Early-bird pricing settings">
          <label className={styles.earlyBirdToggle}>
            <input type="checkbox" checked={form.earlyBirdEnabled} onChange={(e) => updateField("earlyBirdEnabled", e.target.checked)} />
            <span>Enable early-bird pricing</span>
          </label>
          <p className={styles.earlyBirdHint}>Set an optional discounted fee for each registration category. The offer ends as soon as either cutoff is reached, then the regular category fees apply again.</p>
          {form.earlyBirdEnabled ? <div className={styles.earlyBirdFields}>
            <div className={styles.formRow}>
              <label className={styles.label}><span>End after this many registrations</span><input type="number" min={1} step={1} className={styles.input} value={form.earlyBirdRegistrationLimit} onChange={(e) => updateField("earlyBirdRegistrationLimit", e.target.value)} placeholder="Optional slot limit" /></label>
              <label className={styles.label}><span>Or end at this date and time</span><input type="datetime-local" className={styles.input} value={form.earlyBirdDeadline} onChange={(e) => updateField("earlyBirdDeadline", e.target.value)} /></label>
            </div>
            <p className={styles.earlyBirdHint}>Set at least one cutoff. When both are set, whichever happens first ends the offer. Cancelled registrations still count toward the early-bird limit, so cancelling a ticket will not reopen the discount.</p>
          </div> : null}
        </section>
        <div className={styles.formRow}>
          <label className={styles.label}><span>Default entry fee (₱)</span><input type="number" min={0} step="0.01" className={styles.input} value={form.price} onChange={(e) => { updateField("price", e.target.value); updateRegistrationCategory(0, "price", e.target.value); }} /></label>
          <label className={styles.label}><span>Capacity</span><input type="number" min={0} className={styles.input} value={form.capacity} onChange={(e) => updateField("capacity", e.target.value)} /></label>
        </div>
        <label className={styles.label}><span>Banner image</span><div className={styles.uploadBlock}>{form.bannerImageUrl ? <div className={styles.bannerPreview}><Image src={form.bannerImageUrl} alt="Banner preview" width={120} height={68} style={{ objectFit: "cover", borderRadius: 8 }} /><button type="button" className={styles.removeImage} onClick={() => updateField("bannerImageUrl", "")}>Remove</button></div> : <label className={styles.uploadLabel}><ImageIcon size={16} />{uploading ? "Uploading…" : "Upload banner"}<input ref={fileRef} type="file" accept="image/*" className={styles.hiddenFile} onChange={handleUpload} disabled={uploading} /></label>}</div></label>
        {formError ? <p className={styles.error}>{formError}</p> : null}
        <div className={styles.modalActions}><button type="button" className={styles.cancelButton} onClick={closeModal}>Cancel</button><button type="submit" className={styles.saveButton} disabled={saving}>{saving ? "Saving…" : "Save Event"}</button></div>
      </form>
    </div></div> : null}
    {announcementEvent ? <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="announcement-title"><div className={styles.modal}>
      <div className={styles.modalHeader}><div><h2 className={styles.modalTitle} id="announcement-title">Send event announcement</h2><p className={styles.modalDescription}>{announcementEvent.title} · Delivered as an in-app notification to customers with an active registration. The update will also appear in My Events.</p></div><button type="button" className={styles.modalClose} onClick={closeAnnouncement} disabled={sendingAnnouncement} aria-label="Close announcement dialog"><CloseIcon size={20} /></button></div>
      {announcementSuccess ? <><p className={styles.success} role="status">{announcementSuccess}</p><div className={styles.modalActions}><button type="button" className={styles.saveButton} onClick={closeAnnouncement}>Done</button></div></> : <form className={styles.form} onSubmit={handleAnnouncementSubmit}>
        <label className={styles.label}><span>Announcement title</span><input className={styles.input} value={announcementTitle} onChange={(event) => setAnnouncementTitle(event.target.value)} maxLength={120} minLength={3} required /></label>
        <label className={styles.label}><span>Message for participants</span><textarea className={styles.textarea} value={announcementMessage} onChange={(event) => setAnnouncementMessage(event.target.value)} rows={5} maxLength={2000} minLength={5} placeholder="Share schedule changes, venue information, race-day instructions, or other important updates." required /></label>
        <p className={styles.earlyBirdHint}>Registered participants will see this in their notification bell and in the event section of My Events.</p>
        {announcementError ? <p className={styles.error} role="alert">{announcementError}</p> : null}
        <div className={styles.modalActions}><button type="button" className={styles.cancelButton} onClick={closeAnnouncement} disabled={sendingAnnouncement}>Cancel</button><button type="submit" className={styles.saveButton} disabled={sendingAnnouncement || announcementTitle.trim().length < 3 || announcementMessage.trim().length < 5}>{sendingAnnouncement ? "Sending…" : "Send announcement"}</button></div>
      </form>}
    </div></div> : null}
    {pendingDelete ? <div className={styles.overlay} role="dialog" aria-modal="true"><div className={styles.modal}>
      <h2 className={styles.modalTitle}>Delete {pendingDelete.title}?</h2><p className={styles.modalDescription}>This removes the event from the public site and deletes its rider sign ups. Refunds must be issued in GCash separately.</p>
      <div className={styles.modalActions}><button type="button" className={styles.cancelButton} onClick={() => setPendingDelete(null)}>Keep event</button><button type="button" className={styles.dangerButtonSolid} onClick={() => void handleDelete(pendingDelete.id)} disabled={deletingId === pendingDelete.id}>Delete event</button></div>
    </div></div> : null}
  </div>;
}
