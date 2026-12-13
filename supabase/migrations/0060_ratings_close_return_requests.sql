-- Close an order item's return/refund option after the customer submits its rating.
-- Product ratings apply only to the product line in the reviewed order; a custom-build
-- review closes the return option for the complete build.
begin;

create or replace function public.lnr_return_item_context(p_user uuid,p_item uuid)
returns jsonb language plpgsql stable set search_path=public,pg_temp as $$
declare cid uuid;o public.orders%rowtype;i public.order_items%rowtype;eligible boolean;rating_submitted boolean:=false;
begin
 cid:=public.lnr_return_customer(p_user);
 select * into i from public.order_items where id=p_item;
 select * into o from public.orders where id=i.order_id and customer_id=cid;
 if o.id is null then raise exception 'Order item not available.';end if;

 if o.custom_build_id is not null then
  select exists(select 1 from public.customer_build_reviews where order_id=o.id and customer_id=cid) into rating_submitted;
 else
  select exists(select 1 from public.customer_product_reviews where order_id=o.id and customer_id=cid and product_id=i.product_id) into rating_submitted;
 end if;

 eligible:=o.status='completed' and o.completed_at is not null
  and now()>=o.completed_at and now()<o.completed_at+interval '3 days'
  and not rating_submitted;

 return jsonb_build_object(
  'eligible',coalesce(eligible,false),'rating_submitted',coalesce(rating_submitted,false),
  'completed_at',o.completed_at,'deadline',o.completed_at+interval '3 days','order_status',o.status,
  'scope',case when o.custom_build_id is not null then 'build' else 'item' end,
  'product_name',case when o.custom_build_id is not null then 'Custom bike build' else i.product_name end,
  'quantity',case when o.custom_build_id is not null then 1 else i.quantity end,
  'item_value',case when o.custom_build_id is not null then greatest(o.subtotal-o.discount,0) else i.line_total end,
  'build_items',case when o.custom_build_id is not null then
   (select jsonb_agg(jsonb_build_object('product_name',x.product_name,'quantity',x.quantity,'size',x.size,'color',x.color) order by x.id) from public.order_items x where x.order_id=o.id)
   else '[]'::jsonb end,
  'requests',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object(
   'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'mime_type',e.mime_type,'file_name',e.file_name,'byte_size',e.byte_size)) from public.return_evidence e where e.request_id=r.id),'[]'::jsonb),
   'events',coalesce((select jsonb_agg(jsonb_build_object('status',h.status,'note',h.note,'created_at',h.created_at,'actor_role',h.actor_role) order by h.id) from public.return_request_events h where h.request_id=r.id),'[]'::jsonb)
  ) order by r.created_at desc) from public.return_requests r
   where r.order_id=o.id and (o.custom_build_id is not null or r.order_item_id=i.id) and r.customer_id=cid),'[]'::jsonb)
 );
end;$$;

create or replace function public.lnr_prepare_return_upload(p_user uuid,p_item uuid,p_asset uuid,p_name text,p_mime text,p_size integer)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare cid uuid;ctx jsonb;e public.return_evidence%rowtype;ext text;
begin
 cid:=public.lnr_return_customer(p_user);perform pg_advisory_xact_lock(hashtextextended(cid::text,24));
 p_item:=public.lnr_return_target(p_user,p_item);ctx:=public.lnr_return_item_context(p_user,p_item);
 if coalesce((ctx->>'rating_submitted')::boolean,false) then
  raise exception 'A rating has already been submitted for this purchase. Its return/refund option is closed.';
 end if;
 if not coalesce((ctx->>'eligible')::boolean,false) then
  raise exception 'Return requests must be submitted within three days of delivery.';
 end if;
 if p_asset is null or p_size is null or p_size<1 or p_size>20971520 or p_mime is null
  or p_mime not in('image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime')
  or (p_mime like 'image/%' and p_size>5242880) then
  raise exception 'Use a photo up to 5 MB or a video up to 20 MB.';
 end if;
 select * into e from public.return_evidence where id=p_asset;
 if found then
  if e.customer_id<>cid or e.order_item_id<>p_item or e.request_id is not null or e.mime_type<>p_mime or e.byte_size<>p_size then
   raise exception 'Evidence reference is not available.';
  end if;
  return jsonb_build_object('id',e.id,'path',e.object_path);
 end if;
 if (select count(*) from public.return_evidence where customer_id=cid and created_at>clock_timestamp()-interval '10 minutes')>=20 then
  raise exception 'Too many uploads. Please try again in a few minutes.';
 end if;
 ext:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'video/webm' then 'webm' when 'video/quicktime' then 'mov' else 'mp4' end;
 insert into public.return_evidence(id,customer_id,order_item_id,object_path,file_name,mime_type,byte_size)
 values(p_asset,cid,p_item,p_user::text||'/'||p_asset::text||'.'||ext,left(coalesce(nullif(btrim(p_name),''),'Evidence'),120),p_mime,p_size)
 returning * into e;
 return jsonb_build_object('id',e.id,'path',e.object_path);
end;$$;

create or replace function public.lnr_submit_return(p_user uuid,p_item uuid,p_id uuid,p_reason text,p_assets uuid[])
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare cid uuid;o public.orders%rowtype;i public.order_items%rowtype;r public.return_requests%rowtype;asset uuid;e public.return_evidence%rowtype;
begin
 cid:=public.lnr_return_customer(p_user);
 p_item:=public.lnr_return_target(p_user,p_item);
 select * into i from public.order_items where id=p_item for update;
 select * into o from public.orders where id=i.order_id and customer_id=cid for update;
 if o.id is null then raise exception 'Order item not available.';end if;

 select * into r from public.return_requests where id=p_id;
 if found then
  if r.customer_id<>cid or r.order_item_id<>p_item then raise exception 'Request reference is not available.';end if;
  return to_jsonb(r);
 end if;

 if o.status<>'completed' or o.completed_at is null or clock_timestamp()<o.completed_at or clock_timestamp()>=o.completed_at+interval '3 days' then
  raise exception 'Return requests must be submitted within three days of delivery.';
 end if;

 if o.custom_build_id is not null then
  if exists(select 1 from public.customer_build_reviews where order_id=o.id and customer_id=cid) then
   raise exception 'A rating has already been submitted for this purchase. Its return/refund option is closed.';
  end if;
 elsif exists(select 1 from public.customer_product_reviews where order_id=o.id and customer_id=cid and product_id=i.product_id) then
  raise exception 'A rating has already been submitted for this purchase. Its return/refund option is closed.';
 end if;

 if p_id is null or p_reason is null or char_length(btrim(p_reason)) not between 10 and 2000 then
  raise exception 'Explain the reason using 10 to 2000 characters.';
 end if;
 if exists(select 1 from public.return_requests where order_id=o.id and (o.custom_build_id is not null or order_item_id=i.id) and status not in ('rejected','cancelled')) then
  raise exception 'This item already has a return/refund request.';
 end if;
 if coalesce(array_length(p_assets,1),0) not between 1 and 3 or (select count(distinct x) from unnest(p_assets) x)<>array_length(p_assets,1) then
  raise exception 'Attach one to three photos or videos.';
 end if;

 foreach asset in array p_assets loop
  select * into e from public.return_evidence where id=asset for update;
  if e.id is null or e.customer_id<>cid or e.order_item_id<>i.id or e.request_id is not null then
   raise exception 'One of the evidence files is not available.';
  end if;
  if not exists(select 1 from storage.objects s where s.bucket_id='return-evidence' and s.name=e.object_path
   and (s.metadata->>'size')::bigint=e.byte_size and s.metadata->>'mimetype'=e.mime_type) then
   raise exception 'An evidence upload is incomplete. Please retry the upload.';
  end if;
 end loop;

 insert into public.return_requests(id,order_id,order_item_id,customer_id,reason,return_scope)
 values(p_id,o.id,i.id,cid,btrim(p_reason),case when o.custom_build_id is not null then 'build' else 'item' end) returning * into r;
 update public.return_evidence set request_id=r.id where id=any(p_assets);
 insert into public.return_request_events(request_id,actor_id,actor_role,status,note)
 values(r.id,p_user,'customer','pending','Request submitted for admin review.');
 return to_jsonb(r);
end;$$;

revoke all on function public.lnr_return_item_context(uuid,uuid),
 public.lnr_prepare_return_upload(uuid,uuid,uuid,text,text,integer),
 public.lnr_submit_return(uuid,uuid,uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function public.lnr_return_item_context(uuid,uuid),
 public.lnr_prepare_return_upload(uuid,uuid,uuid,text,text,integer),
 public.lnr_submit_return(uuid,uuid,uuid,text,uuid[]) to service_role;

commit;
