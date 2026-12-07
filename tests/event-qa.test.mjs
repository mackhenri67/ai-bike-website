import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Event Q&A tables deny direct browser access and grant service-role access only", async () => {
 const sql=await read("supabase/migrations/0044_event_public_questions_answers.sql");
 assert.match(sql,/alter table public\.event_questions enable row level security/i);
 assert.match(sql,/alter table public\.event_question_answers enable row level security/i);
 assert.match(sql,/revoke all on public\.event_questions,public\.event_question_answers from public,anon,authenticated/i);
 assert.match(sql,/grant all on public\.event_questions,public\.event_question_answers to service_role/i);
});
test("public event questions are available only on published event details and posting requires an active customer",async()=>{
 const route=await read("app/api/events/[eventId]/questions/route.ts");
 assert.match(route,/eq\("status","published"\)/);
 assert.match(route,/chatActor\(false\)/);
 assert.match(route,/customer\.status!=="active"/);
 assert.match(route,/text\.length<5\|\|text\.length>1200/);
});
test("customer answers are authenticated and scoped to the event question",async()=>{
 const route=await read("app/api/events/[eventId]/questions/[questionId]/answers/route.ts");
 assert.match(route,/chatActor\(false\)/);
 assert.match(route,/eq\("event_id",eventId\)/);
 assert.match(route,/author_role:"customer"/);
});
test("admin Q&A listing, replying, and moderation require administrator session",async()=>{
 const route=await read("app/api/admin/event-qa/route.ts");
 assert.equal((route.match(/chatActor\(true\)/g)??[]).length,3);
 assert.match(route,/author_role:"admin"/);
 assert.match(route,/body\.kind!=="question"&&body\.kind!=="answer"/);
});
test("event detail and Messages workspace expose the public Q&A features",async()=>{
 const page=await read("app/events/[slug]/page.tsx");
 const admin=await read("components/chat/AdminMessages.tsx");
 assert.match(page,/<EventQuestions eventId=\{event\.id\}/);
 assert.match(admin,/Event Q&amp;A/);
 assert.match(admin,/<AdminEventQA \/>/);
});


test("admin answers create customer event notifications linking to the event Q&A section", async () => {
 const sql = await read("supabase/migrations/0045_notify_customer_event_question_answers.sql");
 assert.match(sql, /after insert on public\.event_question_answers/i);
 assert.match(sql, /new\.author_role is distinct from 'admin'/i);
 assert.match(sql, /v_question\.author_user_id/i);
 assert.match(sql, /customer_notifications/i);
 assert.match(sql, /event_question_answered/i);
 assert.match(sql, /#event-questions/i);
 assert.match(sql, /on conflict \(dedupe_key\) do nothing/i);
 const component = await read("components/customer/EventQuestions.tsx");
 assert.match(component, /id="event-questions"/);
});
