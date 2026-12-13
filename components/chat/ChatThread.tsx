"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ChatModel } from "./useChatThread";
import { useChatAttachment } from "./useChatAttachment";
import { chatImageUrl } from "@/lib/chat/images";
import { chatFetch } from "./useChatThread";
import { parseProductCardMessage, type ChatProductCard } from "@/lib/chat/product-cards";
import styles from "./ChatThread.module.css";

function MessageImage({ id, role, onLoad }: { id: string; role: "customer" | "admin"; onLoad: () => void }) {
  const [failed, setFailed] = useState(false);
  const url = chatImageUrl(id, role);
  return failed
    ? <p className={styles.imageError}>Image unavailable. Refresh to try again.</p>
    : <a href={url} target="_blank" rel="noreferrer" className={styles.imageLink} aria-label="Open attached image in full size">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="Image attached to this message" width={260} height={200} loading="lazy" className={styles.messageImage} onLoad={onLoad} onError={() => setFailed(true)} />
      </a>;
}

function MessageText({ value }: { value: string }) {
  const parts = value.split(/(https?:\/\/[^\s]+)/g);
  return (
    <p>
      {parts.map((part, index) =>
        /^https?:\/\//.test(part)
          ? <a key={index} href={part} target="_blank" rel="noreferrer">{part}</a>
          : part
      )}
    </p>
  );
}

function ProductRecommendationCard({ product }: { product: ChatProductCard }) {
  const [imageFailed, setImageFailed] = useState(false);
  const price = new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2,
  }).format(product.pricePHP);

  return (
    <a className={styles.recommendationCard} href={`/products/${encodeURIComponent(product.slug)}`}>
      {!imageFailed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.recommendationImage}
          src={product.imageUrl}
          alt={product.name}
          width={76}
          height={76}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className={styles.recommendationImageFallback} aria-hidden="true">LNR</span>
      )}
      <span className={styles.recommendationDetails}>
        <strong>{product.name}</strong>
        <span className={styles.recommendationPrice}>{price}</span>
        <span className={styles.recommendationLink}>View product <span aria-hidden="true">↗</span></span>
      </span>
    </a>
  );
}

export default function ChatThread({
  chat,
  role,
  name,
  initialDraft = "",
  enableProductAssistant = false,
}: {
  chat: ChatModel;
  role: "customer" | "admin";
  name: string;
  initialDraft?: string;
  enableProductAssistant?: boolean;
}) {
  const [draft, setDraft] = useState(initialDraft);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [assistantThinking, setAssistantThinking] = useState(false);
  const [assistantNotice, setAssistantNotice] = useState<string | null>(null);
  const [assistantRetry, setAssistantRetry] = useState<{ conversationId: string; clientId: string; question: string } | null>(null);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const attempt = useRef<{ body: string; image: string | null; id: string } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachment = useChatAttachment(chat.attachmentEndpoint);
  const { messages, markRead } = chat;

  useEffect(() => {
    if (nearBottom.current && scroll.current) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
      void markRead();
    }
  }, [messages, markRead, assistantThinking]);
  useEffect(() => {
    const wake = () => { if (nearBottom.current) void markRead(); };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [markRead]);

  const requestProductAssistant = async (
    conversationId: string,
    clientId: string,
    question: string,
  ) => {
    const retryRequest = { conversationId, clientId, question };
    setAssistantThinking(true);
    setAssistantNotice(null);
    try {
      const result = await chatFetch<{ handled: boolean; reason?: string }>(
        "/api/chat/assistant",
        { conversation_id: conversationId, client_id: clientId, question },
        undefined,
        35_000,
      );
      if (result.handled) {
        setAssistantRetry(null);
        await chat.refresh();
      } else if (result.reason === "human_support") {
        setAssistantRetry(null);
        setAssistantNotice("Your message has been sent to the LNR shop team. They can assist with orders, payments, returns, events and other support concerns here.");
      } else if (result.reason === "rate_limited") {
        setAssistantRetry(retryRequest);
        setAssistantNotice("The AI assistant has reached its short message limit for this conversation. Please try again shortly.");
      } else {
        setAssistantRetry(null);
        setAssistantNotice("I couldn't confidently answer that from the product catalogue. Your message is still in the shop inbox for the team to help with.");
      }
    } catch (error) {
      setAssistantRetry(retryRequest);
      setAssistantNotice(error instanceof Error
        ? error.message
        : "The AI assistant could not respond. Your message was still sent to the shop.");
    } finally {
      setAssistantThinking(false);
    }
  };

  const chooseSuggestedQuestion = (question: string) => {
    setDraft(question);
    composer.current?.focus();
  };

  const toggleHumanSupport = async () => {
    if (supportBusy) return;
    setSupportBusy(true);
    setSupportError(null);
    try {
      await chat.setHumanSupportMode(!chat.humanSupportRequestedAt);
      setAssistantNotice(null);
      setAssistantRetry(null);
    } catch (error) {
      setSupportError(error instanceof Error ? error.message : "Your support preference could not be updated. Please try again.");
    } finally {
      setSupportBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = draft.trim();
    if ((!body && !attachment.imageId) || sendingRef.current || attachment.uploading || (attachment.preview && !attachment.imageId)) return;
    if (!attempt.current || attempt.current.body !== body || attempt.current.image !== attachment.imageId) {
      attempt.current = { body, image: attachment.imageId, id: crypto.randomUUID() };
    }
    const currentAttempt = attempt.current;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    setAssistantNotice(null);
    attachment.beginSend();

    try {
      nearBottom.current = true;
      const sent = await chat.send(body, currentAttempt.id, currentAttempt.image);
      attachment.sent();
      setDraft((current) => current.trim() === body ? "" : current);
      attempt.current = null;

      if (enableProductAssistant && role === "customer" && !chat.humanSupportRequestedAt && body && !currentAttempt.image) {
        void requestProductAssistant(sent.conversation_id, currentAttempt.id, body);
      }
    } catch (error) {
      attachment.failed();
      setSendError(error instanceof Error ? error.message : "Message not sent. Please try again.");
    } finally {
      sendingRef.current = false;
      setSending(false);
      composer.current?.focus();
    }
  };

  return (
    <div className={styles.thread}>
      {chat.error ? <p className={styles.error} role="status">{chat.error} <button type="button" onClick={() => void chat.refresh()}>Retry</button></p> : null}
      <div
        ref={scroll}
        className={styles.messages}
        role="log"
        aria-label="Conversation messages"
        aria-live="polite"
        aria-relevant="additions"
        onScroll={() => {
          const el = scroll.current;
          nearBottom.current = !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (nearBottom.current) void chat.markRead();
        }}
      >
        {chat.hasMore ? (
          <button type="button" className={styles.history} disabled={chat.loadingOlder} onClick={async () => {
            const height = scroll.current?.scrollHeight ?? 0;
            nearBottom.current = false;
            await chat.loadOlder();
            requestAnimationFrame(() => {
              if (scroll.current) scroll.current.scrollTop += scroll.current.scrollHeight - height;
            });
          }}>{chat.loadingOlder ? "Loading…" : "Load earlier messages"}</button>
        ) : null}
        {!chat.loaded && !chat.error ? <p className={styles.empty}>Loading messages…</p> : null}
        {chat.loaded && !messages.length ? (
          role === "customer" && enableProductAssistant ? (
            <article className={`${styles.message} ${styles.incoming} ${styles.assistantWelcome}`} role="status">
              <div className={styles.welcomeIdentity}>
                <span className={styles.welcomeAvatar} aria-hidden="true">AI</span>
                <span>
                  <strong>LNR AI Assistant</strong>
                  <small>Product and store information</small>
                </span>
              </div>
              <p className={styles.welcomeGreeting}>Hi! What can I help you with today?</p>
              <p className={styles.welcomeDescription}>Ask about products, prices and availability, or get help finding the right cycling accessories.</p>
              <div className={styles.quickQuestions} aria-label="Suggested questions">
                <button type="button" onClick={() => chooseSuggestedQuestion("Can you recommend cycling accessories for me?")}>Recommend accessories</button>
                <button type="button" onClick={() => chooseSuggestedQuestion("What are your store hours?")}>Store hours</button>
                <button type="button" onClick={() => chooseSuggestedQuestion("Where is your store located?")}>Store location</button>
              </div>
              <small className={styles.welcomeFootnote}>For orders, payments, returns or event concerns, use Talk to a Human below.</small>
            </article>
          ) : (
            <p className={styles.empty}>This customer has not sent a message yet.</p>
          )
        ) : null}
        {messages.map((message) => {
          const linkedAssistant = message.automated && message.sender_role === "admin" &&
            messages.some((candidate) => candidate.sender_role === "customer" && candidate.client_id === message.client_id);
          const senderLabel = linkedAssistant
            ? "LNR AI Product Assistant"
            : message.automated && role === "admin"
              ? "Automatic away reply"
              : message.sender_role === role ? "You" : name;
          const productMessage = linkedAssistant
            ? parseProductCardMessage(message.body)
            : { text: message.body, products: [] as ChatProductCard[] };
          return (
            <article key={message.id} className={`${styles.message} ${message.sender_role === role ? styles.own : styles.incoming}`}>
              <span className={styles.sender}>{senderLabel}</span>
              {message.image ? <MessageImage id={message.image.id} role={role} onLoad={() => {
                if (nearBottom.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
              }} /> : null}
              {productMessage.text ? <MessageText value={productMessage.text} /> : null}
              {productMessage.products.length ? (
                <div className={styles.recommendations} aria-label="Recommended products">
                  <span className={styles.recommendationsLabel}>Recommended for you</span>
                  {productMessage.products.map((product) => (
                    <ProductRecommendationCard key={product.id} product={product} />
                  ))}
                </div>
              ) : null}
              <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString("en-PH", {
                timeZone: "Asia/Manila",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}</time>
            </article>
          );
        })}
        {assistantThinking ? (
          <div className={`${styles.message} ${styles.incoming} ${styles.assistantTyping}`} role="status">
            <span className={styles.sender}>LNR AI Product Assistant</span>
            <p>Checking the current product catalogue…</p>
          </div>
        ) : null}
      </div>
      {assistantNotice ? (
        <p className={styles.assistantNotice} role="status">
          {assistantNotice}
          {assistantRetry ? (
            <button
              type="button"
              disabled={assistantThinking}
              onClick={() => void requestProductAssistant(
                assistantRetry.conversationId,
                assistantRetry.clientId,
                assistantRetry.question,
              )}
            >
              {assistantThinking ? "Trying again…" : "Try AI again"}
            </button>
          ) : null}
        </p>
      ) : null}
      <form onSubmit={submit} className={styles.composer}>
        {role === "customer" && enableProductAssistant ? (
          <div className={styles.humanSupportBar}>
            <div className={styles.humanSupportCopy}>
              {chat.humanSupportRequestedAt ? (
                <>
                  <strong>Human support requested</strong>
                  <span>The AI assistant is paused. The LNR shop team will reply in this conversation.</span>
                </>
              ) : (
                <span>Prefer help from the LNR shop team?</span>
              )}
            </div>
            <button
              type="button"
              className={styles.humanSupportButton}
              onClick={() => void toggleHumanSupport()}
              disabled={supportBusy || sending || attachment.uploading}
            >
              {supportBusy
                ? "Updating…"
                : chat.humanSupportRequestedAt
                  ? "Back to AI Assistant"
                  : "Talk to a Human"}
            </button>
          </div>
        ) : null}
        {role === "admin" && chat.humanSupportRequestedAt ? (
          <p className={styles.humanSupportAdminNote} role="status">
            This customer requested human support. AI replies are paused until the customer switches back.
          </p>
        ) : null}
        {supportError ? <p className={styles.humanSupportError} role="alert">{supportError}</p> : null}
        {attachment.preview ? (
          <div className={styles.attachment}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={attachment.preview} alt="Image selected to send" width={60} height={60} />
            <div><strong>{attachment.name}</strong><span role="status">{attachment.uploading ? "Uploading image…" : attachment.imageId ? "Ready to send" : "Image not uploaded"}</span></div>
            <button type="button" onClick={attachment.remove} disabled={sending} aria-label="Remove attached image">×</button>
          </div>
        ) : null}
        {attachment.error ? <p className={styles.sendError} role="alert">{attachment.error}{attachment.preview && !attachment.uploading ? <button type="button" onClick={attachment.retry}>Retry upload</button> : null}</p> : null}
        <label className={styles.srOnly} htmlFor={`chat-compose-${role}`}>Message to {name}</label>
        <textarea
          id={`chat-compose-${role}`}
          ref={composer}
          maxLength={2000}
          rows={2}
          value={draft}
          placeholder={enableProductAssistant ? "Ask about products, store hours or location…" : "Write a message…"}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className={styles.composeActions}>
          <div className={styles.composeTools}>
            <input
              ref={fileInput}
              type="file"
              className={styles.srOnly}
              tabIndex={-1}
              aria-label="Choose chat image"
              disabled={sending || attachment.uploading}
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) attachment.choose(file);
              }}
            />
            <button type="button" className={styles.attachButton} disabled={sending || attachment.uploading} onClick={() => fileInput.current?.click()} aria-label="Attach image" title="PNG, JPG or WebP, up to 3MB">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m21 11-8 8a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8-8" /></svg>
            </button>
            <small>{draft.length}/2000</small>
          </div>
          <button type="submit" disabled={sending || attachment.uploading || (!draft.trim() && !attachment.imageId) || !!(attachment.preview && !attachment.imageId)}>
            {sending ? "Sending…" : "Send"}<span aria-hidden="true">↗</span>
          </button>
        </div>
        {sendError ? <p className={styles.sendError} role="alert">{sendError} Your draft is still here.</p> : null}
      </form>
    </div>
  );
}
