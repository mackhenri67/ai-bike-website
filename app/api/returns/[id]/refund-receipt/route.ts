import {NextResponse} from "next/server";
import {returnActor,returnClient,returnHttp,returnUuid,ReturnError,noStore} from "@/lib/returns/server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const BUCKET="return-evidence";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 return returnHttp(async()=>{
  const {customerId}=await returnActor();
  const id=returnUuid((await context.params).id);
  const {data,error}=await returnClient().from("return_requests")
   .select("refund_receipt_path")
   .eq("id",id)
   .eq("customer_id",customerId)
   .eq("status","refunded")
   .maybeSingle();
  if(error||!data?.refund_receipt_path)throw new ReturnError("Refund receipt not available.",404);
  const signed=await returnClient().storage.from(BUCKET).createSignedUrl(data.refund_receipt_path,120);
  if(signed.error||!signed.data)throw new ReturnError("Refund receipt could not be opened. Refresh and try again.",503);
  return NextResponse.redirect(signed.data.signedUrl,{status:302,headers:noStore});
 });
}
