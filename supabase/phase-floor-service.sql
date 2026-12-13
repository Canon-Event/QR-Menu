-- Apply after notifications, table access and service access.
begin;

-- Use the table sign to attach a new, unverified order to its current open visit.
-- The original order RPC still owns price checks, retry keys and phone approval.
create or replace function public.floor_submit_scanned(p_slug text,p_key uuid,p_name text,p_phone text,p_note text,
  p_items jsonb,p_hash text,p_ip text,p_scan uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare outlet public.restaurants; visit uuid; placed jsonb; order_id_value uuid;
begin
  select * into outlet from public.restaurants where slug=p_slug and is_active;
  if outlet.id is not null then perform pg_advisory_xact_lock(hashtextextended(outlet.id::text,0)); end if;
  placed:=public.orders_submit_table(p_slug,p_key,p_name,p_phone,p_note,p_items,p_hash,p_ip,p_scan);
  if placed->>'public_token' is null or outlet.table_verification_required or (placed->>'duplicate')::boolean then
    return placed;
  end if;
  select v.id into visit from public.pos_visits v join public.pos_tables t on t.id=v.table_id
    where t.restaurant_id=outlet.id and t.scan_token=p_scan and v.closed_at is null;
  if visit is not null then
    perform public.platform_require_service(outlet.id,'billing');
    if exists(select 1 from public.pos_visit_orders vo join public.pos_bill_orders bo on bo.order_id=vo.order_id
      where vo.visit_id=visit and bo.active) then
      raise exception 'This table bill has already been issued. Please speak to your waiter.' using errcode='P0409';
    end if;
    select id into strict order_id_value from public.orders where restaurant_id=outlet.id and idempotency_key=p_key;
    insert into public.pos_visit_orders(order_id,visit_id,restaurant_id) values(order_id_value,visit,outlet.id);
  end if;
  return placed;
end $$;
revoke all on function public.floor_submit_scanned(text,uuid,text,text,text,jsonb,text,text,uuid) from public,anon,authenticated;
grant execute on function public.floor_submit_scanned(text,uuid,text,text,text,jsonb,text,text,uuid) to service_role;

create table if not exists public.waiter_calls (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.pos_visits(id) on delete cascade,
  state text not null default 'requested' check (state in ('requested','acknowledged','resolved')),
  created_at timestamptz not null default now(),
  acknowledged_by uuid,
  resolved_by uuid
);
create unique index if not exists waiter_call_active on public.waiter_calls(visit_id) where state <> 'resolved';
create index if not exists waiter_call_history on public.waiter_calls(visit_id,created_at desc);
alter table public.waiter_calls enable row level security;
revoke all on public.waiter_calls from public, anon, authenticated;

create or replace function public.guest_waiter_call(
  p_slug text, p_hash text, p_scan uuid, p_order uuid, p_ip text, p_action text, p_visit uuid, p_previous uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  outlet public.restaurants; phone public.table_guest_sessions; visit public.pos_visits;
  request public.waiter_calls; retry integer;
begin
  if p_ip is null or p_ip !~ '^[a-f0-9]{64}$' or p_action not in ('status','call') then
    return public.table_access_error('Invalid request.',400);
  end if;
  retry := public.request_rate_take('floor-ip-'||p_action||':'||p_ip,case when p_action='call' then 120 else 2400 end,60);
  if retry>0 then return public.table_access_error('Please try again shortly.',429,retry); end if;
  select * into outlet from public.restaurants where slug=p_slug and is_active;
  if not found then return jsonb_build_object('state','unavailable'); end if;
  perform public.platform_require_service(outlet.id,'team');
  perform public.platform_require_service(outlet.id,'billing');
  if not exists(select 1 from public.pos_settings where restaurant_id=outlet.id and enabled) then return jsonb_build_object('state','unavailable'); end if;
  if outlet.table_verification_required then
    perform public.platform_require_service(outlet.id,'table_verification');
    select * into phone from public.table_guest_sessions where restaurant_id=outlet.id and token_hash=p_hash;
    if public.table_access_session_data(phone)->>'state'='approved' then
      select v.* into visit from public.pos_visits v join public.pos_tables t on t.id=v.table_id
      where v.id=phone.visit_id and v.table_id=phone.table_id and (p_scan is null or t.scan_token=p_scan)
        and (p_order is null or exists(select 1 from public.pos_visit_orders vo join public.orders o on o.id=vo.order_id
          where vo.visit_id=v.id and o.public_token=p_order))
        and v.closed_at is null for share of v;
    end if;
  elsif p_order is not null then
    select v.* into visit from public.pos_visits v join public.pos_visit_orders vo on vo.visit_id=v.id
    join public.orders o on o.id=vo.order_id where o.restaurant_id=outlet.id and o.public_token=p_order
      and v.closed_at is null for share of v;
  elsif p_scan is not null then
    select v.* into visit from public.pos_visits v join public.pos_tables t on t.id=v.table_id
    where t.restaurant_id=outlet.id and t.scan_token=p_scan and v.closed_at is null for share of v;
  end if;
  if visit.id is null or (p_visit is not null and visit.id<>p_visit) then return jsonb_build_object('state','unavailable'); end if;
  if p_action='call' then
    if p_visit is distinct from visit.id then return public.table_access_error('Reopen the table menu.',409); end if;
    perform pg_advisory_xact_lock(hashtextextended(visit.id::text,1));
  end if;
  select * into request from public.waiter_calls where visit_id=visit.id order by created_at desc limit 1;
  if p_action='call' and (request.id is null or request.state='resolved') and request.id is not distinct from p_previous then
    retry:=public.request_rate_take('floor-visit:'||visit.id,3,300);
    if retry>0 then return public.table_access_error('Please wait before calling again.',429,retry); end if;
    insert into public.waiter_calls(visit_id) values(visit.id) returning * into request;
  end if;
  return jsonb_build_object('state',coalesce(request.state,'idle'),'visit',visit.id,'call',request.id);
end $$;

-- Manually sending an existing order to the kitchen preserves its progress.
create or replace function public.floor_initial_ticket() returns trigger language plpgsql security definer set search_path='' as $$
declare order_status text;
begin
  select status into order_status from public.orders where id=new.order_id;
  new.state:=case order_status when 'completed' then 'served' when 'cancelled' then 'cancelled'
    when 'preparing' then 'preparing' when 'ready' then 'ready' else new.state end;
  return new;
end $$;
drop trigger if exists floor_initial_ticket on public.pos_kitchen;
create trigger floor_initial_ticket before insert on public.pos_kitchen for each row execute function public.floor_initial_ticket();
revoke all on function public.floor_initial_ticket() from public,anon,authenticated;

-- An order with a kitchen ticket must agree with the physical ticket.
create or replace function public.floor_guard_order() returns trigger language plpgsql security definer set search_path='' as $$
declare ticket_state text;
begin
  select state into ticket_state from public.pos_kitchen where order_id=new.id;
  if found and new.status in ('preparing','ready','completed') and ticket_state is distinct from
      (case new.status when 'completed' then 'served' else new.status end) then
    raise exception 'Update this ticket in Kitchen or Ready to serve.' using errcode='22023';
  end if;
  return new;
end $$;
drop trigger if exists floor_guard_order on public.orders;
create trigger floor_guard_order before update of status on public.orders for each row
  when (old.status is distinct from new.status) execute function public.floor_guard_order();

create or replace function public.floor_sync_ticket() returns trigger language plpgsql security definer set search_path='' as $$
declare before_status text; next_status text; retry integer;
begin
  if auth.uid() is not null then
    retry:=public.request_rate_take('kitchen-move:'||auth.uid(),180,60);
    if retry>0 then raise exception 'Please wait before updating another ticket.' using errcode='PT429'; end if;
  end if;
  next_status:=case new.state when 'served' then 'completed' else new.state end;
  select status into before_status from public.orders where id=new.order_id for update;
  if before_status not in ('completed','cancelled') and before_status<>next_status and
      (next_status='cancelled' or array_position(array['pending','confirmed','preparing','ready','completed'],before_status)
        < array_position(array['pending','confirmed','preparing','ready','completed'],next_status)) then
    update public.orders set status=next_status,version=version+1,updated_at=now() where id=new.order_id;
    insert into public.order_events(restaurant_id,order_id,actor_id,previous_status,status,reason)
      values(new.restaurant_id,new.order_id,auth.uid(),before_status,next_status,'Kitchen ticket '||new.state);
  end if;
  return new;
end $$;
drop trigger if exists floor_sync_ticket on public.pos_kitchen;
create trigger floor_sync_ticket after update of state on public.pos_kitchen for each row
  when (old.state is distinct from new.state) execute function public.floor_sync_ticket();

-- Bring existing nonterminal orders up to the recorded kitchen milestone once.
with previous as materialized (
  select o.id,o.restaurant_id,o.status,case k.state when 'served' then 'completed' else k.state end target
  from public.orders o join public.pos_kitchen k on k.order_id=o.id
  where o.status not in ('completed','cancelled') and k.state in ('preparing','ready','served')
    and array_position(array['pending','confirmed','preparing','ready','completed'],o.status)
      < array_position(array['pending','confirmed','preparing','ready','completed'],case k.state when 'served' then 'completed' else k.state end)
), changed as (
  update public.orders o set status=p.target,version=o.version+1,updated_at=now() from previous p where o.id=p.id returning o.id
)
insert into public.order_events(restaurant_id,order_id,previous_status,status,reason)
  select p.restaurant_id,p.id,p.status,p.target,'Reconciled existing kitchen ticket' from previous p join changed c on c.id=p.id;

create or replace function public.staff_floor(p_restaurant uuid,p_action text,p_id uuid default null,p_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ticket public.pos_kitchen; retry integer; changed uuid;
begin
  if coalesce(public.team_role(p_restaurant),'') not in ('waiter','owner','manager') then
    raise exception 'Floor access denied.' using errcode='42501';
  end if;
  perform public.platform_require_service(p_restaurant,'team');
  perform public.platform_require_service(p_restaurant,'billing');
  retry:=public.request_rate_take('floor-staff:'||auth.uid()||':'||case when p_action='list' then 'read' else 'write' end,120,60);
  if retry>0 then return public.table_access_error('Please try again shortly.',429,retry); end if;
  if p_action='list' then
    return jsonb_build_object('calls',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.id,'table',t.name,'state',c.state,'since',c.created_at) order by c.created_at)
      from public.waiter_calls c join public.pos_visits v on v.id=c.visit_id join public.pos_tables t on t.id=v.table_id
      where v.restaurant_id=p_restaurant and v.closed_at is null and c.state<>'resolved'),'[]'::jsonb),
      'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'version',k.version,'number',o.order_number,
        'table',t.name,'guest',o.customer_name,'lines',k.lines,'since',k.updated_at) order by k.updated_at)
        from public.pos_kitchen k join public.orders o on o.id=k.order_id left join public.pos_visit_orders vo on vo.order_id=o.id
        left join public.pos_visits v on v.id=vo.visit_id left join public.pos_tables t on t.id=v.table_id
        where k.restaurant_id=p_restaurant and k.state='ready' and o.status<>'cancelled'
          and public.platform_service_enabled(p_restaurant,'orders')),'[]'::jsonb));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_restaurant::text,0));
  if p_action='serve' then
    perform public.platform_require_service(p_restaurant,'orders');
    select * into ticket from public.pos_kitchen where id=p_id and restaurant_id=p_restaurant for update;
    if not found or ticket.state<>'ready' or ticket.version is distinct from p_version then
      return public.table_access_error('This ticket has changed. Check the pickup queue.',409);
    end if;
    update public.pos_kitchen set state='served',version=version+1,updated_at=now() where id=ticket.id;
  elsif p_action in ('acknowledge','resolve') then
    update public.waiter_calls c set state=case p_action when 'acknowledge' then 'acknowledged' else 'resolved' end,
      acknowledged_by=case when p_action='acknowledge' then auth.uid() else c.acknowledged_by end,
      resolved_by=case when p_action='resolve' then auth.uid() end
      from public.pos_visits v where c.id=p_id and v.id=c.visit_id and v.restaurant_id=p_restaurant and v.closed_at is null
      and c.state=case p_action when 'acknowledge' then 'requested' else 'acknowledged' end returning c.id into changed;
    if changed is null then return public.table_access_error('This call has changed. Check the floor queue.',409); end if;
  else return public.table_access_error('Unknown action.',400);
  end if;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.guest_waiter_call(text,text,uuid,uuid,text,text,uuid,uuid),public.staff_floor(uuid,text,uuid,integer),
  public.floor_guard_order(),public.floor_sync_ticket() from public, anon, authenticated;
grant execute on function public.guest_waiter_call(text,text,uuid,uuid,text,text,uuid,uuid) to service_role;
grant execute on function public.staff_floor(uuid,text,uuid,integer) to authenticated;
create or replace function public.orders_page(p_restaurant_id uuid,p_history boolean default false,p_cursor_time timestamptz default null,p_cursor_id uuid default null,p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; total bigint; active_count bigint;
begin
  perform public.platform_require_service(p_restaurant_id,'orders');
  perform public.team_require(p_restaurant_id,'orders.read');
  select count(*) filter(where status not in ('completed','cancelled')),count(*) filter(where (status in ('completed','cancelled'))=p_history) into active_count,total from public.orders where restaurant_id=p_restaurant_id;
  select coalesce(jsonb_agg(z order by case when not p_history then z.created_at end,case when p_history then z.created_at end desc,case when not p_history then z.id end,case when p_history then z.id end desc),'[]') into result from (
    select o.id,o.order_number,o.customer_name,o.customer_note,o.status,(select state from public.pos_kitchen where order_id=o.id) kitchen_status,o.version,o.currency,o.total,o.created_at,
      case when public.team_role(p_restaurant_id)='owner' then o.customer_phone else null end customer_phone,
      coalesce((select jsonb_agg(jsonb_build_object('dish_name',i.dish_name,'quantity',i.quantity,'line_total',i.line_total)) from public.order_items i where i.order_id=o.id),'[]') order_items
    from public.orders o where o.restaurant_id=p_restaurant_id and (case when p_id is not null then o.id=p_id else
      (o.status in ('completed','cancelled'))=p_history and (p_cursor_time is null or case when p_history then (o.created_at,o.id)<(p_cursor_time,p_cursor_id) else (o.created_at,o.id)>(p_cursor_time,p_cursor_id) end) end)
    order by case when not p_history then o.created_at end,case when p_history then o.created_at end desc,case when not p_history then o.id end,case when p_history then o.id end desc limit 51
  ) z;
  return jsonb_build_object('orders',result,'total',total,'active_count',active_count,'history',p_history);
end $$;

notify pgrst,'reload schema';
commit;
