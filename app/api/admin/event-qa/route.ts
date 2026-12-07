import { getAdminClient } from "@/lib/supabase/admin";
import { chatActor, chatBody, chatRequest, chatUuid, ChatError } from "@/lib/chat/server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
function dbError(error:{code?:string}):never{
 if(error.code==="42P01"||error.code==="PGRST205")throw new ChatError("Event Q&A is not set up yet. Apply Supabase migration 0044 first.",503);
 throw new ChatError("Event Q&A could not be loaded or updated. Please try again.",500);
}
async function database(){const admin=getAdminClient();if(!admin)throw new ChatError("Event Q&A is temporarily unavailable.",503);return admin;}
export function GET(){return chatRequest(async()=>{
 await chatActor(true);const admin=await database();
 const {data:questions,error}=await admin.from("event_questions").select("id,event_id,author_name,body,created_at").order("created_at",{ascending:false}).limit(200);
 if(error)dbError(error);const rows=questions??[];if(!rows.length)return {questions:[]};
 const ids=rows.map(item=>item.id);const eventIds=[...new Set(rows.map(item=>item.event_id))];
 const [events,answers]=await Promise.all([
  admin.from("events").select("id,title,slug,status").in("id",eventIds),
  admin.from("event_question_answers").select("id,question_id,author_name,author_role,body,created_at").in("question_id",ids).order("created_at",{ascending:true})
 ]);
 if(events.error)dbError(events.error);if(answers.error)dbError(answers.error);
 const eventMap=new Map((events.data??[]).map(item=>[item.id,item]));
 const answerMap=new Map<string,typeof answers.data>();
 for(const answer of answers.data??[])answerMap.set(answer.question_id,[...(answerMap.get(answer.question_id)??[]),answer]);
 return {questions:rows.map(q=>{const event=eventMap.get(q.event_id);return {id:q.id,eventId:q.event_id,authorName:q.author_name,body:q.body,createdAt:q.created_at,event:event?{title:event.title,slug:event.slug,status:event.status}:null,answers:(answerMap.get(q.id)??[]).map(a=>({id:a.id,questionId:a.question_id,authorName:a.author_name,authorRole:a.author_role,body:a.body,createdAt:a.created_at}))};})};
});}
export function POST(request:Request){return chatRequest(async()=>{
 const user=await chatActor(true);const body=await chatBody(request);const questionId=chatUuid(body.question_id);const text=typeof body.body==="string"?body.body.trim():"";
 if(text.length<2||text.length>1200)throw new ChatError("Answers must contain between 2 and 1,200 characters.");
 const admin=await database();const question=await admin.from("event_questions").select("id").eq("id",questionId).maybeSingle();
 if(question.error)dbError(question.error);if(!question.data)throw new ChatError("This question is no longer available.",404);
 const {data,error}=await admin.from("event_question_answers").insert({question_id:questionId,author_user_id:user.id,author_name:"LNR Cycle Center",author_role:"admin",body:text}).select("id").single();
 if(error)dbError(error);return {ok:true,answerId:data.id};
});}
export function DELETE(request:Request){return chatRequest(async()=>{
 await chatActor(true);const body=await chatBody(request);if(body.kind!=="question"&&body.kind!=="answer")throw new ChatError("Choose a question or answer to remove.");
 const id=chatUuid(body.id);const admin=await database();
 if(body.kind==="question"){const {data,error}=await admin.from("event_questions").delete().eq("id",id).select("id").maybeSingle();if(error)dbError(error);if(!data)throw new ChatError("This question is no longer available.",404);}
 else{const {data,error}=await admin.from("event_question_answers").delete().eq("id",id).select("id").maybeSingle();if(error)dbError(error);if(!data)throw new ChatError("This answer is no longer available.",404);}
 return {ok:true};
});}
