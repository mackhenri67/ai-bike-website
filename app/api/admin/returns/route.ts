import {returnAdminActor,returnAdminOrStaffActor,returnBody,returnClient,returnHttp,returnRpc,returnUuid,ReturnError} from "@/lib/returns/server";
import {RETURN_LABELS} from "@/lib/returns/types";
import {recordStaffActivity} from "@/lib/admin/staff-activity";
export const dynamic="force-dynamic";export const runtime="nodejs";
export function GET(request:Request){return returnHttp(async()=>{
 await returnAdminOrStaffActor();const p=new URL(request.url).searchParams;const page=Math.min(1000,Math.max(0,Number(p.get("page"))||0));
 if(!Number.isInteger(page))throw new ReturnError("Invalid page.");
 if(p.get("missingDates")==="1"){
  const {data,error,count}=await returnClient().from("orders").select("id,order_number,customer_name,created_at",{count:"exact"}).eq("status","completed").is("completed_at",null).order("created_at",{ascending:false}).range(page*50,page*50+49);
  if(error)throw new ReturnError("Apply migration 0024 to manage delivery dates.",503);
  return {orders:data??[],page,total:count??0,hasMore:(page+1)*50<(count??0)};
 }
 const kind=p.get("kind");if(kind&&!["all","parts","custom"].includes(kind))throw new ReturnError("Invalid order type.");
 const status=p.get("status")??"all";if(status!=="all"&&!Object.hasOwn(RETURN_LABELS,status))throw new ReturnError("Invalid return status.");
 let q=returnClient().from("return_requests").select("*,order:orders!inner(order_number,customer_name,customer_phone,shipping_address,completed_at,custom_build_id,subtotal,discount,order_items(product_name,quantity)),item:order_items(product_name,quantity,line_total,size,color),evidence:return_evidence(id,mime_type,file_name,byte_size),events:return_request_events(status,note,created_at,actor_role)",{count:"exact"}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*50,page*50+49);
 if(status!=="all")q=q.eq("status",status);
 if(kind==='custom')q=q.not('order.custom_build_id','is',null);
 if(kind==='parts')q=q.is('order.custom_build_id',null);
 const {data,error,count}=await q;
 if(error)throw new ReturnError(["42P01","PGRST205","42703"].includes(error.code)?"Apply return/refund migration 0024 before using this page.":"Return requests could not be loaded.",503);
 return {requests:data??[],total:count??0,page,hasMore:(page+1)*50<(count??0)};
});}
export function POST(request:Request){return returnHttp(async()=>{
 const {user}=await returnAdminActor();const b=await returnBody(request);
 if(b.operation==="record_completion"){
  if(typeof b.when!=="string"||!Number.isFinite(Date.parse(b.when)))throw new ReturnError("Enter a valid delivery date.");
  const orderId=returnUuid(b.order);
  await returnRpc("lnr_set_return_completion",{p_user:user.id,p_order:orderId,p_when:b.when});
  await recordStaffActivity(user,{action:"return_completion_recorded",description:"Recorded a completed return delivery date",entityType:"order",entityId:orderId,entityLabel:`Order ${orderId.slice(0,8)}`});
  return {ok:true};
 }
 if(typeof b.status!=="string"||!["approved","rejected","received","refunded"].includes(b.status)||b.note!=null&&typeof b.note!=="string")throw new ReturnError("Invalid return review.");
 const requestId=returnUuid(b.id);
 if(b.status==="refunded"){
  const {data:record,error}=await returnClient().from("return_requests").select("status,refund_receipt_path").eq("id",requestId).maybeSingle();
  if(error||!record)throw new ReturnError("Return request not found.",404);
  if(record.status!=="received")throw new ReturnError("The returned item must be marked received before recording a refund.");
 }
 const refundedAmount = b.status === "refunded" ? Number(b.refundedAmount) : null;
 if(b.status==="refunded" && (refundedAmount === null || !Number.isFinite(refundedAmount) || refundedAmount <= 0))throw new ReturnError("Enter the actual amount refunded.");
 const result=await returnRpc("lnr_review_return",{p_user:user.id,p_request:requestId,p_status:b.status,p_note:b.note??null,p_refunded_amount:refundedAmount});
 await recordStaffActivity(user,{action:"return_reviewed",description:`Changed return request status to ${b.status}`,entityType:"return_request",entityId:requestId,entityLabel:`Return ${requestId.slice(0,8)}`,metadata:{status:b.status}});
 return result;
});}
