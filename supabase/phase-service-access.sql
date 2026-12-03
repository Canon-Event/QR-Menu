-- Apply last, after platform admin and every installed optional module migration.
begin;
create table if not exists public.platform_plan_services(
  tier integer primary key check(tier in(1,2,3)),features jsonb not null,
  revision integer not null default 0,updated_at timestamptz not null default now(),updated_by uuid
);
create table if not exists public.platform_restaurant_services(
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  enabled boolean not null default true,overrides jsonb not null default '{}',revision integer not null default 0,
  updated_at timestamptz not null default now(),updated_by uuid
);
create index if not exists plan_subscription_service_lookup on public.plan_subscriptions(restaurant_id,paid_until);
alter table public.platform_plan_services enable row level security;
alter table public.platform_restaurant_services enable row level security;
revoke all on public.platform_plan_services,public.platform_restaurant_services from public,anon,authenticated,service_role;
grant select on public.platform_plan_services,public.platform_restaurant_services to service_role;

create or replace function public.platform_service_keys()returns text[] language sql immutable set search_path='' as $$
  select array['digital_menu','photos','videos','models_3d','menu_design','csv_tools','ai_menu','orders','billing','table_verification','inventory','loyalty','employees','team','analytics','notifications'];
$$;
-- Preserve operational access on existing installations. Media follows the previous tier flags.
insert into public.platform_plan_services(tier,features)
select tier,jsonb_object_agg(k,case when k='models_3d' then tier=3 when k in('photos','videos') then tier>=2 else true end)
from generate_series(1,3)tier cross join unnest(public.platform_service_keys())k group by tier on conflict(tier) do nothing;

create or replace function public.platform_access_tier(r uuid)returns integer language sql stable security definer set search_path='' as $$
  select case when exists(select 1 from public.plan_subscriptions where restaurant_id=r)
    then coalesce((select max(tier) from public.plan_subscriptions where restaurant_id=r and paid_until>now()),1)
    else (select tier from public.restaurants where id=r) end;
$$;
create or replace function public.platform_service_raw(r uuid,k text)returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select coalesce(a.enabled,true) and coalesce((a.overrides->>k)::boolean,(p.features->>k)::boolean,false)
    from public.platform_plan_services p left join public.platform_restaurant_services a on a.restaurant_id=r
    where p.tier=public.platform_access_tier(r)),false);
$$;
create or replace function public.platform_service_enabled(r uuid,k text)returns boolean language sql stable security definer set search_path='' as $$
  select k=any(public.platform_service_keys()) and public.platform_service_raw(r,k)
    and(case when k=any(array['photos','videos','models_3d','orders','menu_design','csv_tools','ai_menu']) then public.platform_service_raw(r,'digital_menu')
      when k='table_verification' then public.platform_service_raw(r,'orders') and public.platform_service_raw(r,'digital_menu') else true end);
$$;
create or replace function public.platform_require_service(r uuid,k text)returns void language plpgsql stable security definer set search_path='' as $$
begin
  if r is null or not public.platform_service_enabled(r,k) then raise exception 'Service access revoked: %',k using errcode='42501';end if;
  -- Staff memberships do not bypass a revoked staff-workspace entitlement.
  if auth.uid() is not null and not exists(select 1 from public.restaurants where id=r and owner_id=auth.uid())
    and to_regclass('public.restaurant_team') is not null then
    if exists(select 1 from public.restaurant_team where restaurant_id=r and user_id=auth.uid() and active)
      and not public.platform_service_enabled(r,'team') then raise exception 'Staff workspace access revoked' using errcode='42501';end if;
  end if;
end $$;
create or replace function public.restaurant_service_access(p_restaurant uuid)returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('restaurantId',p_restaurant,'tier',public.platform_access_tier(p_restaurant),
    'enabled',coalesce((select enabled from public.platform_restaurant_services where restaurant_id=p_restaurant),true),
    'features',(select jsonb_object_agg(k,public.platform_service_enabled(p_restaurant,k))from unnest(public.platform_service_keys())k))
    where exists(select 1 from public.restaurants where id=p_restaurant);
$$;
create or replace function public.platform_public_services()returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_agg(jsonb_build_object('tier',tier,'features',features)order by tier)from public.platform_plan_services;
$$;
create or replace function public.platform_service_admin_read(p_actor uuid,p_restaurant uuid default null)returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if p_actor is null then raise exception 'Administrator required' using errcode='42501';end if;
  if p_restaurant is null then
    select jsonb_build_object('plans',jsonb_agg(to_jsonb(p)||jsonb_build_object('restaurants',(select count(*)from public.restaurants r where public.platform_access_tier(r.id)=p.tier))order by p.tier))into result from public.platform_plan_services p;
  else
    select public.restaurant_service_access(r.id)||jsonb_build_object('name',r.name,'overrides',coalesce(a.overrides,'{}'),'revision',coalesce(a.revision,0),'planDefaults',p.features)
      into result from public.restaurants r join public.platform_plan_services p on p.tier=public.platform_access_tier(r.id)
      left join public.platform_restaurant_services a on a.restaurant_id=r.id where r.id=p_restaurant;
    if result is null then raise exception 'Restaurant not found' using errcode='P0002';end if;
  end if;
  insert into public.platform_audit(actor_id,action,target_id)values(p_actor,'view.service_access',p_restaurant::text);
  return result;
end $$;
create or replace function public.platform_service_update(p_actor uuid,p_kind text,p_data jsonb,p_reason text)returns jsonb language plpgsql security definer set search_path='' as $$
declare previous jsonb;result jsonb;f jsonb;r uuid;t integer;expected integer;
begin
  if p_actor is null or length(trim(coalesce(p_reason,'')))not between 5 and 500 then raise exception 'Administrator and reason required' using errcode='22023';end if;
  expected:=(p_data->>'revision')::integer;
  if expected is null or expected<0 then raise exception 'Revision required' using errcode='22023';end if;
  if p_kind='plan' then
    t:=(p_data->>'tier')::integer;f:=p_data->'features';
    if t not in(1,2,3)or jsonb_typeof(f)<>'object' then raise exception 'Invalid plan services' using errcode='22023';end if;
    if(select count(*)from jsonb_each(f))<>cardinality(public.platform_service_keys())or exists(select 1 from jsonb_each(f)where not key=any(public.platform_service_keys())or jsonb_typeof(value)<>'boolean')then raise exception 'Invalid service flags' using errcode='22023';end if;
    select to_jsonb(p)into previous from public.platform_plan_services p where tier=t for update;
    if(previous->>'revision')::integer<>expected then raise exception 'Service settings changed; reload before saving' using errcode='40001';end if;
    update public.platform_plan_services set features=f,revision=revision+1,updated_at=now(),updated_by=p_actor where tier=t returning to_jsonb(platform_plan_services)into result;
  elsif p_kind='restaurant' then
    r:=(p_data->>'restaurant_id')::uuid;f:=p_data->'overrides';
    if r is null or not exists(select 1 from public.restaurants where id=r)or jsonb_typeof(f)<>'object'or jsonb_typeof(p_data->'enabled')<>'boolean' then raise exception 'Invalid restaurant services' using errcode='22023';end if;
    if exists(select 1 from jsonb_each(f)where not key=any(public.platform_service_keys())or jsonb_typeof(value)not in('boolean','null'))then raise exception 'Invalid overrides' using errcode='22023';end if;
    perform pg_advisory_xact_lock(hashtextextended(r::text,1192));
    select to_jsonb(a)into previous from public.platform_restaurant_services a where restaurant_id=r for update;
    if coalesce((previous->>'revision')::integer,0)<>expected then raise exception 'Service settings changed; reload before saving' using errcode='40001';end if;
    insert into public.platform_restaurant_services(restaurant_id,enabled,overrides,revision,updated_by)
      values(r,(p_data->>'enabled')::boolean,jsonb_strip_nulls(f),1,p_actor)
      on conflict(restaurant_id)do update set enabled=excluded.enabled,overrides=excluded.overrides,revision=platform_restaurant_services.revision+1,updated_at=now(),updated_by=p_actor
      returning to_jsonb(platform_restaurant_services)into result;
  else raise exception 'Unknown service update' using errcode='22023';end if;
  insert into public.platform_audit(actor_id,action,target_id,restaurant_id,reason,details)values(p_actor,'services.'||p_kind||'_updated',coalesce(r::text,t::text),r,trim(p_reason),jsonb_build_object('before',previous,'after',result));
  return result;
end $$;

-- Restrictive policies also protect direct Supabase table calls, alongside existing ownership RLS.
do $$declare item record;begin
  for item in select * from(values
    ('categories','digital_menu'),('dishes','digital_menu'),('ingredients','inventory'),('dish_ingredients','inventory'),
    ('orders','orders'),('order_items','orders'),('order_events','orders'),
    ('employees','employees'),('departments','employees'),('outlets','employees'),('attendance','employees'),('attendance_records','employees'),('leave_requests','employees'),('leave_balances','employees'),('performance_reviews','employees'),('payroll_runs','employees'),('payroll_security','employees'),('employee_documents','employees'),('employee_announcements','employees'),('employee_audit_logs','employees'),
    ('loyalty_programs','loyalty'),('loyalty_members','loyalty'),('loyalty_stamps','loyalty'),('loyalty_rewards','loyalty'),('loyalty_activity','loyalty'),
    ('restaurant_team','team'),('team_access_events','team'),('menu_visits','analytics'),('customer_feedback','analytics'),('ai_menu_jobs','ai_menu'),('table_guest_sessions','table_verification'),('table_access_events','table_verification'),
    ('notification_inbox','notifications'),('notification_preferences','notifications'),('notification_settings','notifications'),('notification_push_subscriptions','notifications'),('notification_signals','notifications'),
    ('pos_settings','billing'),('pos_bills','billing'),('pos_payments','billing'),('pos_refunds','billing'),('pos_credits','billing'),('pos_checkouts','billing'),('pos_tables','billing'),('pos_visits','billing'),('pos_kitchen_tickets','billing'),('pos_closings','billing')
  )as pairs(tbl,feature)loop
    if exists(select 1 from information_schema.columns where table_schema='public' and table_name=item.tbl and column_name='restaurant_id')then
      execute format('drop policy if exists platform_service_guard on public.%I',item.tbl);
      execute format('create policy platform_service_guard on public.%I as restrictive for all to anon,authenticated using(public.platform_service_enabled(restaurant_id,%L)) with check(public.platform_service_enabled(restaurant_id,%L))',item.tbl,item.feature,item.feature);
    end if;
  end loop;
end $$;

-- Column-level changes cannot be used to bypass media/customization switches.
create or replace function public.platform_service_columns()returns trigger language plpgsql security definer set search_path='' as $$
declare k text;col text;before_row jsonb:=case when tg_op='INSERT'then '{}'::jsonb else to_jsonb(old)end;after_row jsonb:=to_jsonb(new);r uuid;
begin
  if tg_table_name='restaurants'then r:=new.id;else r:=new.restaurant_id;end if;
  if tg_table_name='dishes'then
    perform public.platform_require_service(r,'digital_menu');
    foreach col in array array['image_url','video_url','model_url']loop
      if after_row->>col is not null and after_row->col is distinct from before_row->col then
        k:=case col when 'image_url'then 'photos' when 'video_url'then 'videos'else 'models_3d'end;
        perform public.platform_require_service(r,k);
      end if;
    end loop;
  elsif tg_op='UPDATE' then
    if new.template is distinct from old.template or new.custom_css is distinct from old.custom_css
      or(after_row->'template_settings')is distinct from(before_row->'template_settings')
      or(after_row->'basic_menu_style')is distinct from(before_row->'basic_menu_style')
      or(after_row->'menu_presentation')is distinct from(before_row->'menu_presentation')
      or(after_row->'qr_foreground')is distinct from(before_row->'qr_foreground')
      or(after_row->'qr_background')is distinct from(before_row->'qr_background')
      or(after_row->'qr_margin')is distinct from(before_row->'qr_margin') then perform public.platform_require_service(r,'menu_design');end if;
    if after_row->>'menu_mode'='ordering'and(after_row->'menu_mode')is distinct from(before_row->'menu_mode')then perform public.platform_require_service(r,'orders');end if;
  end if;return new;
end $$;
drop trigger if exists platform_service_columns on public.dishes;
create trigger platform_service_columns before insert or update on public.dishes for each row execute function public.platform_service_columns();
drop trigger if exists platform_service_columns on public.restaurants;
create trigger platform_service_columns before update on public.restaurants for each row execute function public.platform_service_columns();

-- Wrap installed security-definer user entry points. Preserve each original execute grant.
-- Reapply this migration after an optional module migration replaces its functions.
do $$declare item record;fn record;rest_arg text;expr text;args text;body text;roles text[];role_name text;base_name text;begin
  for item in select * from(values
    ('orders_submit','orders'),('orders_submit_table','orders'),('orders_page','orders'),('orders_change','orders'),('orders_authorize','orders'),
    ('pos_owner_action','billing'),('pos_refund_payment','billing'),('restaurant_financial_report','analytics'),
    ('team_admin','team'),('team_workspace','team'),('team_order','orders'),('table_access_staff','table_verification'),('table_access_guest','table_verification'),
    ('loyalty_join','loyalty'),('loyalty_award','loyalty'),('loyalty_redeem','loyalty'),('loyalty_reverse','loyalty'),
    ('ai_menu_state','ai_menu'),('ai_menu_begin','ai_menu'),('ai_menu_publish','ai_menu'),('ai_menu_configure','ai_menu'),('ai_menu_discard','ai_menu'),
    ('notification_feed','notifications'),('notification_read','notifications'),('notification_configure','notifications'),('notification_push_register','notifications'),('notification_open','notifications')
  )as pairs(fn,feature)loop
    for fn in select p.*,pg_get_function_arguments(p.oid) as full_args,pg_get_function_identity_arguments(p.oid) as identity_args,pg_get_function_result(p.oid) as result_type
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname=item.fn loop
      base_name:=item.fn||'_service_base';
      if position('perform public.platform_require_service('in fn.prosrc)>0 then continue;end if;
      select a into rest_arg from unnest(fn.proargnames)a where a in('p_restaurant_id','p_restaurant','r')limit 1;
      if rest_arg is null and 'p_slug'=any(fn.proargnames)then expr:='(select id from public.restaurants where slug=p_slug)';
      elsif rest_arg is not null then expr:=quote_ident(rest_arg);else continue;end if;
      select string_agg(quote_ident(a),','order by ord)into args from unnest(fn.proargnames)with ordinality names(a,ord);
      roles:='{}';foreach role_name in array array['anon','authenticated','service_role']loop
        if has_function_privilege(role_name,fn.oid,'EXECUTE')then roles:=array_append(roles,role_name);end if;
      end loop;
      -- Keep the public function's OID so stored SQL dependencies cannot retain an unguarded entry point.
      -- Refresh the private implementation if an optional module replaced the public function.
      execute replace(pg_get_functiondef(fn.oid),'FUNCTION public.'||quote_ident(item.fn)||'(','FUNCTION public.'||quote_ident(base_name)||'(');
      execute format('revoke all on function public.%I(%s)from public,anon,authenticated,service_role',base_name,fn.identity_args);
      body:=format('begin perform public.platform_require_service(%s,%L);',expr,item.feature);
      if fn.result_type='void'then body:=body||format('perform public.%I(%s);return;end',base_name,args);
      elsif fn.proretset then body:=body||format('return query select * from public.%I(%s);end',base_name,args);
      else body:=body||format('return public.%I(%s);end',base_name,args);end if;
      execute format('create or replace function public.%I(%s)returns %s language plpgsql security definer set search_path='''' as %L',item.fn,fn.full_args,fn.result_type,body);
      execute format('revoke all on function public.%I(%s)from public,anon,authenticated,service_role',item.fn,fn.identity_args);
      foreach role_name in array roles loop execute format('grant execute on function public.%I(%s)to %I',item.fn,fn.identity_args,role_name);end loop;
    end loop;
  end loop;
end $$;

-- Private administration/snapshots; only the boolean predicate is available to RLS callers.
do $$begin
  if to_regprocedure('public.notification_allowed(uuid,text,uuid)')is not null
    and not exists(select 1 from pg_proc where oid=to_regprocedure('public.notification_allowed(uuid,text,uuid)')and position('platform_service_enabled'in prosrc)>0)then
    execute replace(pg_get_functiondef(to_regprocedure('public.notification_allowed(uuid,text,uuid)')),'FUNCTION public.notification_allowed(','FUNCTION public.notification_allowed_service_base(');
    revoke all on function public.notification_allowed_service_base(uuid,text,uuid)from public,anon,authenticated,service_role;
    execute $definition$create or replace function public.notification_allowed(r uuid,t text,u uuid)returns boolean language sql stable security definer set search_path='' as $body$
      select public.platform_service_enabled(r,'notifications')
        and(exists(select 1 from public.restaurants where id=r and owner_id=u)or public.platform_service_enabled(r,'team'))
        and public.platform_service_enabled(r,case when t like 'order.%'then 'orders'when t like 'inventory.%'then 'inventory'when t like 'leave.%'then 'employees'when t like 'feedback.%'then 'analytics'else 'billing'end)
        and public.notification_allowed_service_base(r,t,u)
    $body$
    $definition$;
    revoke all on function public.notification_allowed(uuid,text,uuid)from public,anon,authenticated,service_role;
  end if;
end $$;
create or replace function public.platform_storage_service(bucket text,path text)returns boolean language plpgsql stable security definer set search_path='' as $$
declare prefix text:=split_part(path,'/',1);r uuid;
begin
  if bucket not in('restaurant-logos','employee-photos','dish-images','dish-videos','dish-models')then return true;end if;
  if prefix!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'then return false;end if;
  r:=prefix::uuid;
  if not coalesce((select enabled from public.platform_restaurant_services where restaurant_id=r),true)then return false;end if;
  if bucket='restaurant-logos'then return split_part(path,'/',2)<>'templates'or public.platform_service_enabled(r,'menu_design');end if;
  return public.platform_service_enabled(r,case bucket when 'employee-photos'then 'employees'when 'dish-images'then 'photos'when 'dish-videos'then 'videos'else 'models_3d'end);
end $$;
do $$declare action text;begin
  if to_regclass('storage.objects')is not null then
    drop policy if exists platform_service_private_read on storage.objects;
    create policy platform_service_private_read on storage.objects as restrictive for select to authenticated
      using(bucket_id<>'employee-photos'or public.platform_storage_service(bucket_id,name));
    foreach action in array array['insert','update','delete']loop
      execute format('drop policy if exists platform_service_%s on storage.objects',action);
      if action='insert'then execute 'create policy platform_service_insert on storage.objects as restrictive for insert to authenticated with check(public.platform_storage_service(bucket_id,name))';
      elsif action='update'then execute 'create policy platform_service_update on storage.objects as restrictive for update to authenticated using(public.platform_storage_service(bucket_id,name)) with check(public.platform_storage_service(bucket_id,name))';
      else execute 'create policy platform_service_delete on storage.objects as restrictive for delete to authenticated using(public.platform_storage_service(bucket_id,name))';end if;
    end loop;
  end if;
end $$;
revoke all on function public.platform_storage_service(text,text)from public;
grant execute on function public.platform_storage_service(text,text)to authenticated;
revoke all on function public.platform_service_keys(),public.platform_access_tier(uuid),public.platform_service_raw(uuid,text),public.platform_require_service(uuid,text),public.restaurant_service_access(uuid),public.platform_service_admin_read(uuid,uuid),public.platform_service_update(uuid,text,jsonb,text),public.platform_service_columns()from public,anon,authenticated,service_role;
revoke all on function public.platform_service_enabled(uuid,text)from public;
grant execute on function public.platform_service_enabled(uuid,text)to anon,authenticated,service_role;
grant execute on function public.restaurant_service_access(uuid),public.platform_service_admin_read(uuid,uuid),public.platform_service_update(uuid,text,jsonb,text)to service_role;
revoke all on function public.platform_public_services()from public,anon,authenticated,service_role;
grant execute on function public.platform_public_services()to service_role;
commit;
