import { getAdminClient } from "@/lib/supabase/admin";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { chatActor, chatBody, chatRequest, chatUuid, ChatError } from "@/lib/chat/server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
type Context={params:Promise<{eventId:string}>};
function dbError(error:{code?:string}):never{
 if(error.code==="42P01"||error.code==="PGRST205")throw new ChatError("Event questions are not set up yet. Please ask the shop administrator to apply migration 0044.",503);
 throw new ChatError("Event questions could not be loaded or saved. Please try again.",500);
}
async function publishedEvent(eventId:string){
 const admin=getAdminClient();if(!admin)throw new ChatError("Event questions are temporarily unavailable.",503);
 const {data,error}=await admin.from("events").select("id").eq("id",eventId).eq("status","published").maybeSingle();
 if(error)dbError(error);if(!data)throw new ChatError("This event is not available for public questions.",404);return admin;
}
async function activeCustomer(){
 const user=await chatActor(false);const customer=await getOrCreateCustomer(user);
 if(!customer||customer.status!=="active")throw new ChatError("An active customer account is required to ask or answer questions.",403);
 const parts=(customer.full_name||"Customer").trim().replace(/\s+/g," ").split(" ");
 const name=parts.length>1?parts[0]+" "+parts[parts.length-1].slice(0,1).toUpperCase()+".":parts[0];
 return {user,authorName:(name||"Customer").slice(0,80)};
}
export function GET(_request:Request,context:Context){return chatRequest(async()=>{
 const eventId=chatUuid((await context.params).eventId);const admin=await publishedEvent(eventId);
 const {data:questions,error}=await admin.from("event_questions").select("id,author_name,body,created_at").eq("event_id",eventId).order("created_at",{ascending:false}).limit(150);
 if(error)dbError(error);const rows=questions??[];if(!rows.length)return {questions:[]};
 const ids=rows.map(item=>item.id);
 const result=await admin.from("event_question_answers").select("id,question_id,author_name,author_role,body,created_at").in("question_id",ids).order("created_at",{ascending:true});
 if(result.error)dbError(result.error);
 const grouped=new Map<string,typeof result.data>();
 for(const answer of result.data??[])grouped.set(answer.question_id,[...(grouped.get(answer.question_id)??[]),answer]);
 return {questions:rows.map(item=>({id:item.id,authorName:item.author_name,body:item.body,createdAt:item.created_at,answers:(grouped.get(item.id)??[]).map(answer=>({id:answer.id,authorName:answer.author_name,authorRole:answer.author_role,body:answer.body,createdAt:answer.created_at}))}))};
});}
export function POST(request:Request,context:Context){return chatRequest(async()=>{
 const {user,authorName}=await activeCustomer();const body=await chatBody(request);const text=typeof body.body==="string"?body.body.trim():"";
 if(text.length<5||text.length>1200)throw new ChatError("Questions must contain between 5 and 1,200 characters.");
 const eventId=chatUuid((await context.params).eventId);const admin=await publishedEvent(eventId);const since=new Date(Date.now()-60_000).toISOString();
 const rate=await admin.from("event_questions").select("id",{count:"exact",head:true}).eq("author_user_id",user.id).gt("created_at",since);
 if(rate.error)dbError(rate.error);if((rate.count??0)>=5)throw new ChatError("You are posting too quickly. Please wait a minute before trying again.",429);
 const {data,error}=await admin.from("event_questions").insert({event_id:eventId,author_user_id:user.id,author_name:authorName,body:text}).select("id").single();
 if(error)dbError(error);return {ok:true,questionId:data.id};
});}
