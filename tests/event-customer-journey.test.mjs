import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("customers can discover published events and open an event detail page", async () => {
  const listing = await source("app/events/page.tsx");
  const detail = await source("app/events/[slug]/page.tsx");
  const data = await source("lib/data/customer/events.ts");

  assert.match(listing, /listPublishedEvents\(!showAll\)/);
  assert.match(listing, /href={\`\/events\/\$\{event\.slug\}\`}/);
  assert.match(data, /from\("events"\).*?eq\("status",\s*"published"\)/s);
  assert.match(detail, /getPublishedEventBySlug\(slug\)/);
  assert.match(detail, /<EventQuestions eventId={event\.id}/);
});

test("event registration validates the signed-in customer and event requirements before creating a ticket", async () => {
  const page = await source("app/events/[slug]/register/page.tsx");
  const action = await source("app/events/[slug]/register/action.ts");
  const data = await source("lib/data/customer/events.ts");

  assert.match(page, /getUser\(\)/);
  assert.match(page, /getMyActiveEventRegistration\(event\.id\)/);
  assert.match(action, /getUser\(\)/);
  assert.match(action, /isEventRegistrationOpen\(event\)/);
  assert.match(action, /emergency_contact_name/);
  assert.match(action, /emergency_contact_phone/);
  assert.match(action, /categories\.some\(\(item\) => item\.name === category\)/);
  assert.match(data, /lnr_register_event_with_contact_v2/);
  assert.match(data, /ACTIVE_EVENT_REGISTRATION_MESSAGE/);
});

test("payment confirmation cannot be opened by another customer or used to bypass payment submission", async () => {
  const confirmation = await source("app/event-payment/[code]/confirmation/page.tsx");
  const paymentAction = await source("app/event-payment/[code]/action.ts");

  assert.match(confirmation, /requireCustomer/);
  assert.match(confirmation, /reg\.customer_id !== customer\.id/);
  assert.ok(confirmation.includes("reg.payment_status!=='paid'"));
  assert.match(confirmation, /!reg\.proof_screenshot_url/);
  assert.ok(confirmation.includes("redirect(") && confirmation.includes("/event-payment/"));
  assert.match(paymentAction, /submitEventGcashPayment/);
});

test("the confirmation screen and My Events expose the same ticket for follow-up", async () => {
  const confirmation = await source("app/event-payment/[code]/confirmation/page.tsx");
  const myEvents = await source("app/my-events/page.tsx");
  const ticket = await source("components/customer/EventTicketCard.tsx");
  const details = await source("app/profile/events/[registrationId]/page.tsx");

  assert.match(confirmation, /<EventTicketCard registration={reg}/);
  assert.match(confirmation, /Go to My Events/);
  assert.match(myEvents, /listMyEventRegistrations\(customer\.id\)/);
  assert.match(ticket, /reg\.registration_code/);
  assert.match(ticket, /reg\.category/);
  assert.match(details, /\/profile\?tab=events&ticket=/);
  assert.ok(details.includes('<EventTicketDialog registration={registration} />'));
});

test("event announcements are shown only to customers with active, paid registrations", async () => {
  const data = await source("lib/data/customer/events.ts");
  const details = await source("app/profile/events/[registrationId]/page.tsx");
  const migration = await source("supabase/migrations/0042_approved_event_announcements_only.sql");

  assert.match(data, /\.eq\("status",\s*"registered"\)/);
  assert.match(data, /\.eq\("payment_status",\s*"paid"\)/);
  assert.match(details, /canViewEventAnnouncements\(registration\)/);
  assert.match(migration, /r\.status = 'registered'/);
  assert.match(migration, /r\.payment_status = 'paid'/);
  assert.match(migration, /purge_unapproved_event_announcement_notifications/);
});

test("time-sensitive event reminders are sent only to confirmed participants and are deduplicated", async () => {
  const reminders = await source("app/api/cron/event-reminders/route.ts");

  assert.ok(reminders.includes("process.env.CRON_SECRET"));
  assert.ok(reminders.includes('request.headers.get("authorization")'));
  assert.match(reminders, /\.eq\("status",\s*"registered"\)/);
  assert.match(reminders, /\.eq\("payment_status",\s*"paid"\)/);
  assert.match(reminders, /event-reminder-24h:/);
  assert.match(reminders, /onConflict:\s*"dedupe_key"/);
});

test("admin answers to public event questions notify only the original asker", async () => {
  const adminNotification = await source("supabase/migrations/0045_notify_customer_event_question_answers.sql");
  const qAndA = await source("components/customer/EventQuestions.tsx");

  assert.match(qAndA, /id="event-questions"/);
  assert.match(adminNotification, /new\.author_role is distinct from 'admin'/);
  assert.match(adminNotification, /v_question\.author_user_id/);
  assert.match(adminNotification, /event_question_answered/);
  assert.match(adminNotification, /#event-questions/);
});


test("admin dashboard surfaces unanswered community questions and deep-links to Event Q&A", async () => {
  const insights = await source("lib/data/admin/business-insights.ts");
  const dashboard = await source("app/admin/(shell)/dashboard/page.tsx");
  const messages = await source("components/chat/AdminMessages.tsx");

  assert.match(insights, /from\("event_questions"\)/);
  assert.match(insights, /from\("event_question_answers"\)/);
  assert.match(insights, /author_role", "admin"/);
  assert.match(insights, /pendingEventQuestions/);
  assert.match(dashboard, /Customer questions awaiting an LNR reply/);
  assert.match(dashboard, /admin\/messages\?view=event-qa/);
  assert.match(messages, /useSearchParams/);
  assert.match(messages, /requestedView === "event-qa"/);
});


test("customer event details follow the banner, announcements, and two-column registration layout", async () => {
  const details = await source("app/profile/events/[registrationId]/page.tsx");
  const layout = await source("app/profile/events/event-details-layout.module.css");
  const announcementsAt = details.indexOf("className={styles.announcementPanel}");
  const detailsAt = details.indexOf("className={styles.contentGrid}");
  const rightColumn = details.slice(details.indexOf("<aside className={styles.sideColumn}>"), details.indexOf("</aside>"));

  assert.ok(announcementsAt >= 0 && announcementsAt < detailsAt);
  assert.ok(rightColumn.indexOf("className={styles.nextStepPanel}") < rightColumn.indexOf("className={styles.paymentPanel}"));
  assert.match(details, /Event Announcements/);
  assert.match(details, /You're all caught up!/);
  assert.match(layout, /\.announcementPanel/);
  assert.match(layout, /grid-template-columns:minmax\(0,1\.4fr\) minmax\(285px,\.78fr\)/);
});


test("event details open the ticket in place and the ticket dialog can print only the ticket", async () => {
  const details = await source("app/profile/events/[registrationId]/page.tsx");
  const dialog = await source("components/customer/EventTicketDialog.tsx");
  const dialogCss = await source("components/customer/EventTicketDialog.module.css");

  assert.ok(details.includes('<EventTicketDialog registration={registration} />'));
  assert.ok(dialog.includes("dialog.showModal()"));
  assert.match(dialog, /window\.print\(\)/);
  assert.match(dialog, /Print e-ticket/);
  assert.ok(dialog.includes('<EventTicketCard registration={registration} />'));
  assert.match(dialogCss, /@media print/);
  assert.match(dialogCss, /visibility:hidden/);
});
