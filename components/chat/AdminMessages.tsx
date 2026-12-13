"use client";
import { useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import type { ChatConversation, ChatInbox } from "@/lib/chat/types";
import type { ChatAwaySettings } from "@/lib/data/admin/chat-away";
import { saveChatAwaySettings } from "@/app/admin/(shell)/messages/away-message-actions";
import ChatThread from "./ChatThread";
import ChatIcon from "./ChatIcon";
import AdminEventQA from "./AdminEventQA";
import CustomerBuildReviewsManager from "@/components/admin/customers/CustomerBuildReviewsManager";
import type { AdminBuildReview } from "@/lib/data/customer/build-reviews";
import type { AdminProductReview } from "@/lib/data/customer/product-reviews";
import { Trash2Icon as TrashIcon } from "@/components/admin/icons";
import { chatFetch, useChatThread } from "./useChatThread";
import { stripProductCardPayload } from "@/lib/chat/product-cards";
import styles from "./AdminMessages.module.css";

function merge(old: ChatConversation[], next: ChatConversation[]) {
  const map = new Map(old.map(item => [item.id, item]));
  next.forEach(item => map.set(item.id, item));
  return [...map.values()].sort((a, b) => Date.parse(b.last_message_at) - Date.parse(a.last_message_at) || b.id.localeCompare(a.id));
}
function Conversation({ conversation, back, remove, canDelete }: { conversation: ChatConversation; back: () => void; remove: () => void; canDelete: boolean }) {
  const chat = useChatThread(`/api/admin/messages/${conversation.id}`, 5000, "admin");
  return <div className={styles.conversation}>
    <header className={styles.threadHeader}><button type="button" className={styles.back} onClick={back}>← Inbox</button><div className={styles.threadIdentity}><h2>{conversation.customer_name}</h2><p>{conversation.customer_email || "Customer conversation"}</p></div>{canDelete ? <button type="button" className={styles.deleteIconButton} onClick={remove} aria-label="Delete conversation" title="Delete conversation"><TrashIcon size={19}/></button> : null}</header>
    <ChatThread chat={chat} role="admin" name={conversation.customer_name}/>
  </div>;
}
export default function AdminMessages({
  initialAwaySettings,
  awaySettingsError,
  canDeleteConversations = true,
  initialBuildReviews = [],
  initialProductReviews = [],
}: {
  initialAwaySettings: ChatAwaySettings;
  awaySettingsError: string | null;
  canDeleteConversations?: boolean;
  initialBuildReviews?: AdminBuildReview[];
  initialProductReviews?: AdminProductReview[];
}) {
  const searchParams = useSearchParams();
  const requestedView = searchParams.get("view");
  const [view, setView] = useState<"inbox" | "event-qa" | "reviews">(
    requestedView === "event-qa" || requestedView === "reviews" ? requestedView : "inbox"
  );
  const [search, setSearch] = useState("");
  const [awayEnabled, setAwayEnabled] = useState(initialAwaySettings.enabled);
  const [awaySavedEnabled, setAwaySavedEnabled] = useState(initialAwaySettings.enabled);
  const [awayState, awayFormAction, awaySaving] = useActionState(saveChatAwaySettings, {
    saved: false,
    error: null,
  });
  const awayDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (awayState.saved && typeof awayState.enabled === "boolean") setAwaySavedEnabled(awayState.enabled);
  }, [awayState.saved, awayState.enabled]);
  useEffect(() => {
    if (requestedView === "event-qa" || requestedView === "reviews") {
      setView(requestedView);
    }
  }, [requestedView]);
  const [query, setQuery] = useState("");
  const [inbox, setInbox] = useState<ChatInbox & { query: string }>({ conversations: [], has_more: false, unread_count: 0, query: "" });
  const [selected, setSelected] = useState<ChatConversation | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  const olderLoaded = useRef(false);
  const removed = useRef(new Set<string>());
  const [deleting,setDeleting] = useState<ChatConversation|null>(null);
  const [deletingBusy,setDeletingBusy] = useState(false);
  const [deleteError,setDeleteError] = useState<string|null>(null);
  const [notice,setNotice] = useState<string|null>(null);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(deleting)confirmDialog.current?.showModal();},[deleting]);
  const removeConversation=async()=>{
    if(!deleting || deletingBusy)return;
    setDeletingBusy(true);setDeleteError(null);
    try {
      const response=await fetch(`/api/admin/messages/${deleting.id}`,{method:"DELETE",credentials:"same-origin"});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error || "Could not delete conversation.");
      removed.current.add(deleting.id);
      setInbox(previous=>({...previous,conversations:previous.conversations.filter(item=>item.id!==deleting.id)}));
      setSelected(null);setDeleting(null);
      setNotice(result.cleanupPending ? "Conversation deleted. Attachment storage cleanup is pending and will retry on a later deletion." : "Conversation deleted.");
      window.dispatchEvent(new CustomEvent("lnr:messages-updated"));
    } catch(e){setDeleteError(e instanceof Error ? e.message : "Could not delete conversation.");}
    finally{setDeletingBusy(false);}
  };

  useEffect(() => {
    let active = true, busy = false;
    olderLoaded.current = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const data = await chatFetch<ChatInbox>(`/api/admin/messages?${new URLSearchParams({ q: query })}`, undefined, controller.signal);
        if (!active) return;
        setInbox(previous => ({ ...data, query, conversations: previous.query === query && olderLoaded.current ? merge(previous.conversations, data.conversations).filter(item=>!removed.current.has(item.id)) : data.conversations.filter(item=>!removed.current.has(item.id)), has_more: olderLoaded.current && previous.query === query ? previous.has_more : data.has_more }));
        setLoaded(true); setError(null);
      } catch (e) { if (active && !controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load conversations."); }
      finally { busy = false; }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 5000);
    const wake = () => void refresh();
    const seen = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) setInbox(previous => ({ ...previous, conversations: previous.conversations.map(item => item.id === id ? { ...item, unread_count: 0 } : item) }));
      void refresh();
    };
    window.addEventListener("lnr:messages-updated", seen); window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => { active = false; controller.abort(); window.clearInterval(interval); window.removeEventListener("lnr:messages-updated", seen); window.removeEventListener("focus", wake); document.removeEventListener("visibilitychange", wake); };
  }, [query, retry]);

  const more = async () => {
    const last = inbox.conversations.at(-1);
    if (!last || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = new URLSearchParams({ q: query, before_id: last.id, before_time: last.last_message_at });
      const data = await chatFetch<ChatInbox>(`/api/admin/messages?${next}`);
      olderLoaded.current = true;
      setInbox(previous => previous.query === query ? { ...data, query, conversations: merge(previous.conversations, data.conversations).filter(item=>!removed.current.has(item.id)) } : previous);
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load conversations."); }
    finally { setLoadingMore(false); }
  };
  return <section className={styles.page}>
    <div className={styles.heading}>
      <div>
        <h1 className={styles.title}>Messages</h1>
        <p className={styles.subtitle}>Manage customer conversations, event discussions, and customer reviews.</p>
      </div>
      <button
        type="button"
        className={styles.awayButton}
        onClick={() => awayDialog.current?.showModal()}
        aria-label={`Configure away message. Automatic away replies are ${awaySavedEnabled ? "on" : "off"}.`}
      >
        <span className={`${styles.awayDot} ${awaySavedEnabled ? styles.awayDotOn : ""}`} aria-hidden="true" />
        <span>Away message</span>
        <span className={`${styles.awayStatus} ${awaySavedEnabled ? styles.awayStatusOn : ""}`}>{awaySavedEnabled ? "On" : "Off"}</span>
      </button>
    </div>
    <div className={styles.viewTabs} role="tablist" aria-label="Message workspace">
      <button type="button" role="tab" aria-selected={view === "inbox"} className={view === "inbox" ? styles.viewTabActive : styles.viewTab} onClick={() => setView("inbox")}>Private Messages</button>
      <button type="button" role="tab" aria-selected={view === "event-qa"} className={view === "event-qa" ? styles.viewTabActive : styles.viewTab} onClick={() => setView("event-qa")}>Event Q&amp;A</button>
      <button type="button" role="tab" aria-selected={view === "reviews"} className={view === "reviews" ? styles.viewTabActive : styles.viewTab} onClick={() => setView("reviews")}>Reviews</button>
    </div>
    {view === "reviews" ? <CustomerBuildReviewsManager initialReviews={initialBuildReviews} initialProductReviews={initialProductReviews} /> : view === "inbox" ? <>
    {notice?<p role="status">{notice}</p>:null}
    {error ? <p className={styles.error} role="status">{error} <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p> : null}
    <div className={`${styles.inbox} ${selected ? styles.selected : ""}`}>
      <aside className={styles.listPane} aria-label="Customer conversations">
        <form className={styles.search} onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setSelected(null); }}>
          <label htmlFor="conversation-search" className={styles.srOnly}>Search customers</label><input id="conversation-search" value={search} maxLength={80} placeholder="Search name or email" onChange={event => setSearch(event.target.value)}/><button type="submit">Search</button>
        </form>
        <div className={styles.list}>
          {!loaded && !error ? <p className={styles.empty}>Loading conversations…</p> : null}
          {loaded && !inbox.conversations.length ? <p className={styles.empty}>{query ? "No matching conversations." : "Customers appear here when they send their first message."}</p> : null}
          {inbox.conversations.map(item => <button key={item.id} type="button" className={`${styles.listItem} ${selected?.id === item.id ? styles.active : ""}`} aria-pressed={selected?.id === item.id} onClick={() => setSelected(item)}>
            <span className={styles.avatar}>{item.customer_name.slice(0, 1).toUpperCase()}</span><span className={styles.preview}><strong>{item.customer_name}</strong>{item.human_support_requested_at ? <small className={styles.humanRequested}>Human support requested</small> : null}<span>{item.last_automated ? "Away reply: " : item.last_sender === "admin" ? "You: " : ""}{stripProductCardPayload(item.last_message)}</span><time dateTime={item.last_message_at}>{new Date(item.last_message_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time></span>
            {item.unread_count > 0 ? <span className={styles.unread} aria-label={`${item.unread_count} unread messages`}>{item.unread_count > 99 ? "99+" : item.unread_count}</span> : null}
          </button>)}
          {inbox.has_more ? <button type="button" className={styles.loadMore} onClick={() => void more()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more conversations"}</button> : null}
        </div>
      </aside>
      <div className={styles.threadPane}>{selected ? <Conversation key={selected.id} conversation={selected} back={() => setSelected(null)} canDelete={canDeleteConversations} remove={()=>{setDeleteError(null);setDeleting(selected);}}/> : <div className={styles.welcome}><ChatIcon size={42}/><h2>Your customer inbox</h2><p>Select a conversation to read messages and send a reply.</p></div>}</div>
    </div>
  {canDeleteConversations && deleting ? <dialog ref={confirmDialog} className={styles.confirmDialog} aria-labelledby="delete-conversation-title" onCancel={event=>{if(deletingBusy)event.preventDefault();else setDeleting(null);}}>
    <h2 id="delete-conversation-title">Delete conversation?</h2>
    <p>This permanently removes the conversation with {deleting.customer_name}, including messages and image attachments, for both you and the customer. The customer can start a new conversation afterward.</p>
    {deleteError?<p role="alert" className={styles.error}>{deleteError}</p>:null}
    <div className={styles.confirmActions}><button type="button" autoFocus disabled={deletingBusy} onClick={()=>setDeleting(null)}>Keep conversation</button><button type="button" disabled={deletingBusy} className={styles.deleteButton} onClick={()=>void removeConversation()}>{deletingBusy?"Deleting…":"Delete conversation"}</button></div>
   </dialog>:null}
    </> : <AdminEventQA />}
    <dialog
      ref={awayDialog}
      className={styles.awayDialog}
      aria-labelledby="away-message-title"
      onCancel={() => awayDialog.current?.close()}
    >
      <div className={styles.awayDialogHeader}>
        <div>
          <h2 id="away-message-title">Away message</h2>
          <p>Automatically reply to customers when the shop is away.</p>
        </div>
        <button
          type="button"
          className={styles.awayClose}
          onClick={() => awayDialog.current?.close()}
          aria-label="Close away message settings"
        >×</button>
      </div>
      {awaySettingsError ? <p className={styles.awayError} role="alert">{awaySettingsError}</p> : null}
      {awayState.error ? <p className={styles.awayError} role="alert">{awayState.error}</p> : null}
      {awayState.saved ? <p className={styles.awaySuccess} role="status">Away message settings saved.</p> : null}
      <form action={awayFormAction} className={styles.awayForm}>
        <label className={styles.awayToggle}>
          <span>
            <strong>Send automatic away replies</strong>
            <small>When enabled, customers receive this message during the hours below.</small>
          </span>
          <input
            type="checkbox"
            name="enabled"
            checked={awayEnabled}
            onChange={event => setAwayEnabled(event.target.checked)}
            disabled={awaySaving}
          />
        </label>
        <div className={styles.awayField}>
          <label htmlFor="away-message">Message customers will receive</label>
          <textarea
            id="away-message"
            name="message"
            rows={4}
            maxLength={1000}
            defaultValue={initialAwaySettings.message}
            placeholder="Thanks for contacting LNR Cycle Center. We are currently away..."
            disabled={awaySaving}
          />
          <small>Up to 1000 characters. This reply is sent automatically when a customer messages during your away hours.</small>
        </div>
        <div className={styles.awayTimes}>
          <div className={styles.awayField}>
            <label htmlFor="away-start-time">Start time</label>
            <input id="away-start-time" name="start_time" type="time" defaultValue={initialAwaySettings.startTime} required disabled={awaySaving}/>
          </div>
          <div className={styles.awayField}>
            <label htmlFor="away-end-time">End time</label>
            <input id="away-end-time" name="end_time" type="time" defaultValue={initialAwaySettings.endTime} required disabled={awaySaving}/>
          </div>
        </div>
        <p className={styles.awayNote}>
          Philippine time (Asia/Manila). Overnight schedules are supported—for example, 6:00 PM to 8:00 AM.
          The start time is included and the end time is not. Only one automatic reply is sent per conversation in each scheduled away window.
        </p>
        <div className={styles.awayActions}>
          <button type="button" className={styles.awayCancel} onClick={() => awayDialog.current?.close()} disabled={awaySaving}>Cancel</button>
          <button type="submit" className={styles.awaySave} disabled={awaySaving}>{awaySaving ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </dialog>
  </section>;
}
