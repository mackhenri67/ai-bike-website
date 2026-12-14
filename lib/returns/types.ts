export const RETURN_BUCKET="return-evidence";
export const RETURN_MIME_TYPES=["image/jpeg","image/png","image/webp","video/mp4","video/webm","video/quicktime"] as const;
export const RETURN_LABELS={pending:"Awaiting admin review",approved:"Approved — choose return method",rejected:"Rejected",cancelled:"Cancelled by you",return_selected:"Return method selected",received:"Returned item received",refunded:"Refund recorded"} as const;
export type ReturnStatus=keyof typeof RETURN_LABELS;
export type ReturnEvidence={id:string;mime_type:string;file_name:string;byte_size:number};
export type ReturnRecord={
 return_scope?:"item"|"build";
 id:string;order_id:string;order_item_id:string;customer_id:string;reason:string;status:ReturnStatus;
 return_method:"rider_pickup"|"store_dropoff"|null;pickup_details:string|null;review_note:string|null;
 reviewed_at:string|null;refund_reference:string|null;refund_receipt_path?:string|null;refunded_amount?:number|null;refunded_at?:string|null;created_at:string;updated_at:string;
 evidence:ReturnEvidence[];events?:{status:string;note:string|null;created_at:string;actor_role:string}[];
 order?:{order_number:string;customer_name:string;customer_phone:string|null;shipping_address:string|null;completed_at:string|null;custom_build_id?:string|null;subtotal?:number;discount?:number;order_items?:{product_name:string;quantity:number}[]};
 item?:{product_name:string;quantity:number;line_total:number;size:string|null;color:string|null};
};
export type ReturnContext={rating_submitted?:boolean;scope?:"item"|"build";eligible:boolean;completed_at:string|null;deadline:string|null;order_status:string;product_name:string;quantity:number;item_value:number;requests:ReturnRecord[]};
export const returnAmount=(request:ReturnRecord):number=>{
 if(request.status==="refunded"&&request.refunded_amount!=null){
  const actual=Number(request.refunded_amount);
  if(Number.isFinite(actual)&&actual>0)return actual;
 }
 const value=(raw:unknown)=>{const parsed=Number(raw??0);return Number.isFinite(parsed)?Math.max(0,parsed):0;};
 const subtotal=value(request.order?.subtotal);
 const discount=Math.min(subtotal,value(request.order?.discount));
 if(request.return_scope==="build")return Math.max(0,subtotal-discount);
 const lineTotal=value(request.item?.line_total);
 return subtotal>0?Math.max(0,lineTotal*((subtotal-discount)/subtotal)):lineTotal;
};
export const formatReturnAmount=(request:ReturnRecord)=>new Intl.NumberFormat("en-PH",{style:"currency",currency:"PHP"}).format(returnAmount(request));
export const returnEvidenceUrl=(id:string,admin=false)=>"/api/returns/evidence/"+encodeURIComponent(id)+(admin?"?admin=1":"");
