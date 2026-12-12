import {randomUUID} from "node:crypto";
import {returnAdminActor,returnAdminOrStaffActor,returnClient,returnHttp,returnUuid,ReturnError,noStore} from "@/lib/returns/server";
import {NextResponse} from "next/server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const BUCKET="return-evidence";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 return returnHttp(async()=>{
  const {user}=await returnAdminActor();
  const id=returnUuid((await context.params).id);
  const form=await request.formData();
  const file=form.get("file");
  if(!(file instanceof File))throw new ReturnError("Choose a refund receipt screenshot.");
  const mime=file.type.toLowerCase();
  if(!["image/jpeg","image/png","image/webp"].includes(mime)||file.size<1||file.size>10*1024*1024)
   throw new ReturnError("Use a JPG, PNG or WebP screenshot up to 10 MB.");
  const client=returnClient();
  const {data:record,error:lookupError}=await client.from("return_requests").select("id,status,refund_receipt_path").eq("id",id).maybeSingle();
  if(lookupError||!record)throw new ReturnError("Return request not found.",404);
  if(record.status!=="received")throw new ReturnError("The returned item must be marked received before attaching a refund receipt.");
  const ext=mime==="image/jpeg"?"jpg":mime==="image/png"?"png":"webp";
  const path="admin-refund-receipts/"+id+"/"+randomUUID()+"."+ext;
  const bytes=Buffer.from(await file.arrayBuffer());
  const {error:uploadError}=await client.storage.from(BUCKET).upload(path,bytes,{contentType:mime,upsert:false});
  if(uploadError)throw new ReturnError("The refund receipt could not be uploaded. Please try again.",503);
  const {error:updateError}=await client.from("return_requests").update({refund_receipt_path:path,updated_at:new Date().toISOString()}).eq("id",id).eq("status","received");
  if(updateError){
   await client.storage.from(BUCKET).remove([path]);
   throw new ReturnError("The refund receipt could not be saved. Please try again.",503);
  }
  if(record.refund_receipt_path)await client.storage.from(BUCKET).remove([record.refund_receipt_path]);
  return {ok:true};
 });
}
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 return returnHttp(async()=>{
  await returnAdminOrStaffActor();
  const id=returnUuid((await context.params).id);
  const {data,error}=await returnClient().from("return_requests").select("refund_receipt_path").eq("id",id).maybeSingle();
  if(error||!data?.refund_receipt_path)throw new ReturnError("Refund receipt not found.",404);
  const signed=await returnClient().storage.from(BUCKET).createSignedUrl(data.refund_receipt_path,120);
  if(signed.error||!signed.data)throw new ReturnError("Refund receipt could not be opened.",503);
  return NextResponse.redirect(signed.data.signedUrl,{status:302,headers:noStore});
 });
}
