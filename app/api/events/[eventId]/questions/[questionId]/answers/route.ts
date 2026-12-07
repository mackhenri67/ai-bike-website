import { getAdminClient } from "@/lib/supabase/admin";
import { getOrCreateCustomer } from "@/lib/data/customer/customers";
import { chatActor, chatBody, chatRequest, chatUuid, ChatError } from "@/lib/chat/server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
type Context={params:Promise<{eventId:string;questionId:string}>};
export function POST(request:Request,context:Context){return chatRequest(async()=>{
 const user=await chatActor(false);const customer=await getOrCreateCustomer(user);
 if(!customer||customer.status!=="active")throw new ChatError("An active customer account is required to answer questions.",403);
 const body=await chatBody(request);const text=typeof body.body==="string"?body.body.trim():"";
 if(text.length<2||text.length>1200)throw new ChatError("Answers must contain between 2 and 1,200 characters.");
 const params=await context.params;const eventId=chatUuid(params.eventId);const questionId=chatUuid(params.questionId);
 const admin=getAdminClient();if(!admin)throw new ChatError("Event questions are temporarily unavailable.",503);
 const {data:event,error:eventError}=await admin.from("events").select("id").eq("id",eventId).eq("status","published").maybeSingle();
 if(eventError)throw new ChatError("The event could not be checked. Please try again.",500);if(!event)throw new ChatError("This event is not available for public questions.",404);
 const {data:question,error:questionError}=await admin.from("event_questions").select("id").eq("id",questionId).eq("event_id",eventId).maybeSingle();
 if(questionError){if(questionError.code==="42P01"||questionError.code==="PGRST205")throw new ChatError("Event questions are not set up yet. Please ask the shop administrator to apply migration 0044.",503);throw new ChatError("The question could not be checked. Please try again.",500);}
 if(!question)throw new ChatError("This question is no longer available.",404);
 const since=new Date(Date.now()-60_000).toISOString();
 const rate=await admin.from("event_question_answers").select("id",{count:"exact",head:true}).eq("author_user_id",user.id).gt("created_at",since);
 if(rate.error){if(rate.error.code==="42P01"||rate.error.code==="PGRST205")throw new ChatError("Event questions are not set up yet. Please ask the shop administrator to apply migration 0044.",503);throw new ChatError("Your answer could not be saved. Please try again.",500);}
 if((rate.count??0)>=10)throw new ChatError("You are posting too quickly. Please wait a minute before trying again.",429);
 const parts=(customer.full_name||"Customer").trim().replace(/\s+/g," ").split(" ");const name=parts.length>1?parts[0]+" "+parts[parts.length-1].slice(0,1).toUpperCase()+".":parts[0];
 const {data,error}=await admin.from("event_question_answers").insert({question_id:questionId,author_user_id:user.id,author_name:(name||"Customer").slice(0,80),author_role:"customer",body:text}).select("id").single();
 if(error){if(error.code==="42P01"||error.code==="PGRST205")throw new ChatError("Event questions are not set up yet. Please ask the shop administrator to apply migration 0044.",503);throw new ChatError("Your answer could not be saved. Please try again.",500);}
 return {ok:true,answerId:data.id};
});}
