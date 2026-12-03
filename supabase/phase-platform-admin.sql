-- Apply after phase-subscriptions.sql and phase-rate-limiting.sql.
begin;
create table if not exists public.platform_plan_versions(
  id uuid primary key default gen_random_uuid(),plan_key text not null check(plan_key in ('standard','premium')),
  monthly_paise integer not null check(monthly_paise between 100 and 10000000),setup_paise integer not null default 0 check(setup_paise between 0 and 10000000),
  provider_plan_id text,current_version boolean not null default false,created_at timestamptz not null default now(),created_by uuid
);
create unique index if not exists platform_current_plan on public.platform_plan_versions(plan_key) where current_version;
insert into public.platform_plan_versions(plan_key,monthly_paise,setup_paise,current_version)
  select 'standard',149900,0,true where not exists(select 1 from public.platform_plan_versions where plan_key='standard');
insert into public.platform_plan_versions(plan_key,monthly_paise,setup_paise,current_version)
  select 'premium',299900,160000,true where not exists(select 1 from public.platform_plan_versions where plan_key='premium');
alter table public.plan_subscriptions add column if not exists monthly_paise integer;
alter table public.plan_subscriptions add column if not exists setup_paise integer;
alter table public.plan_subscriptions add column if not exists pricing_version uuid references public.platform_plan_versions(id);
alter table public.plan_subscriptions add column if not exists pending_plan_key text;
alter table public.plan_subscriptions add column if not exists pending_plan_id text;
alter table public.plan_subscriptions add column if not exists pending_monthly_paise integer;
alter table public.plan_subscriptions add column if not exists pending_pricing_version uuid references public.platform_plan_versions(id);
alter table public.plan_subscriptions add column if not exists pending_requested_at timestamptz;
alter table public.plan_subscriptions add column if not exists revoked_payment_id text;
-- Historical subscriptions without snapshots predate the new Premium price. Preserve their original terms.
update public.plan_subscriptions set monthly_paise=case when plan_key='premium' then 459900 else 149900 end,
  setup_paise=case when plan_key='premium' then 340000 else 0 end where monthly_paise is null;

create table if not exists public.platform_audit(
  id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),actor_id uuid,
  action text not null,target_id text,restaurant_id uuid,reason text not null default '',details jsonb not null default '{}'
);
create index if not exists platform_audit_date on public.platform_audit(created_at desc);
create table if not exists public.platform_events(
  id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),
  level text not null check(level in ('info','warning','error')),service text not null,code text not null,restaurant_id uuid,details jsonb not null default '{}'
);
create index if not exists platform_events_date on public.platform_events(created_at desc);
create table if not exists public.platform_operations(
  id uuid primary key default gen_random_uuid(),request_key uuid not null unique,actor_id uuid not null,
  action text not null check(action in ('refund','plan_change','cancel')),subscription_id uuid not null references public.plan_subscriptions(id),
  restaurant_id uuid not null,payload jsonb not null,reason text not null,
  state text not null default 'reserved' check(state in ('reserved','pending','processed','failed')),
  provider_id text,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create unique index if not exists platform_one_pending_operation on public.platform_operations(subscription_id,action) where state in ('reserved','pending');
create table if not exists public.platform_payment_ledger(
  payment_id text primary key,subscription_id uuid not null references public.plan_subscriptions(id),restaurant_id uuid not null,
  amount_paise integer not null,currency text not null default 'INR',refunded_paise integer not null default 0,
  captured_at timestamptz not null,paid_until timestamptz not null
);
create table if not exists public.platform_incidents(
  id uuid primary key default gen_random_uuid(),title text not null,severity text not null check(severity in ('minor','major','critical')),
  status text not null check(status in ('investigating','identified','monitoring','resolved')),service text not null,
  description text not null,created_by uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),resolved_at timestamptz
);
create table if not exists public.platform_incident_updates(
  id uuid primary key default gen_random_uuid(),incident_id uuid not null references public.platform_incidents(id),actor_id uuid not null,
  status text not null,message text not null,created_at timestamptz not null default now()
);
create table if not exists public.platform_health_checks(
  id uuid primary key default gen_random_uuid(),service text not null,status text not null check(status in ('operational','degraded','unavailable','not_configured')),
  latency_ms integer,summary text not null,checked_at timestamptz not null default now()
);
create index if not exists platform_health_time on public.platform_health_checks(service,checked_at desc);
alter table public.contact_messages add column if not exists status text not null default 'new';
alter table public.contact_messages add column if not exists assigned_to uuid;
alter table public.contact_messages add column if not exists updated_at timestamptz not null default now();
create table if not exists public.platform_contact_notes(
  id uuid primary key default gen_random_uuid(),message_id uuid not null references public.contact_messages(id),actor_id uuid not null,
  note text not null,created_at timestamptz not null default now()
);
do $$ declare t text;begin
  foreach t in array array['platform_plan_versions','platform_audit','platform_events','platform_operations','platform_payment_ledger','platform_incidents','platform_incident_updates','platform_health_checks','platform_contact_notes'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
    execute format('grant select on public.%I to service_role',t);
  end loop;
end $$;

create or replace function public.platform_catalog() returns jsonb language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by plan_key),'[]') from public.platform_plan_versions p where current_version;
$$;
create or replace function public.platform_operation_lookup(p_request_key uuid)returns jsonb language sql security definer set search_path='' as $$
  select to_jsonb(o) from public.platform_operations o where request_key=p_request_key;
$$;

-- Preserve the original billing state machine while adding immutable price snapshots and planned switches.
do $$ begin
  if to_regprocedure('public.plan_billing_action_base(text,jsonb)') is null then
    alter function public.plan_billing_action(text,jsonb) rename to plan_billing_action_base;
  end if;
end $$;
create or replace function public.plan_billing_action(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;s public.plan_subscriptions;v public.platform_plan_versions;through timestamptz;
begin
  if p_action='apply' then
    select * into s from public.plan_subscriptions where id=(p_data->>'id')::uuid;
    perform pg_advisory_xact_lock(hashtextextended(s.restaurant_id::text,761));
    select * into s from public.plan_subscriptions where id=s.id for update;
    if p_data->>'revoked_payment_id' is not null then
      update public.plan_subscriptions set revoked_payment_id=p_data->>'revoked_payment_id' where id=s.id;
    end if;
    if p_data->>'payment_id'=s.revoked_payment_id then p_data:=p_data-'paid_until'-'payment_id'; end if;
    if (p_data->>'switch_plan')::boolean is true and p_data->>'paid_until' is not null and s.pending_plan_id=p_data->>'verified_plan_id' then
      update public.plan_subscriptions set plan_key=pending_plan_key,tier=case when pending_plan_key='premium' then 3 else 2 end,
        provider_plan_id=pending_plan_id,monthly_paise=pending_monthly_paise,setup_paise=0,pricing_version=pending_pricing_version,
        pending_plan_key=null,pending_plan_id=null,pending_monthly_paise=null,pending_pricing_version=null,pending_requested_at=null where id=s.id;
    end if;
  end if;
  result:=public.plan_billing_action_base(p_action,p_data);
  if p_action='reserve' and (result->>'fresh')::boolean then
    select * into v from public.platform_plan_versions where plan_key=result->>'plan_key' and current_version;
    update public.plan_subscriptions set monthly_paise=v.monthly_paise,setup_paise=v.setup_paise,pricing_version=v.id where id=(result->>'id')::uuid;
    select to_jsonb(p)||jsonb_build_object('fresh',true) into result from public.plan_subscriptions p where id=(result->>'id')::uuid;
  elsif p_action='apply' then
    select * into s from public.plan_subscriptions where id=(result->>'id')::uuid;
    update public.subscriptions set tier=s.tier where id=s.id;
    if p_data->>'payment_id' is not null and p_data->>'paid_until' is not null then
      insert into public.platform_payment_ledger(payment_id,subscription_id,restaurant_id,amount_paise,captured_at,paid_until)
        values(p_data->>'payment_id',s.id,s.restaurant_id,(p_data->>'amount_paise')::integer,to_timestamp((p_data->>'captured_at')::bigint),to_timestamp((p_data->>'paid_until')::bigint))
        on conflict(payment_id) do nothing;
    end if;
    if p_data->>'revoked_payment_id' is not null then
      update public.platform_payment_ledger set refunded_paise=amount_paise where payment_id=p_data->>'revoked_payment_id' and subscription_id=s.id;
    end if;
  end if;
  return result;
end $$;

create or replace function public.platform_read(p_actor uuid,p_resource text,p_query text default '',p_filter text default '',p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;rows jsonb;total integer;offset_rows integer:=greatest(0,least(p_page,10000)-1)*30;
begin
  if p_actor is null or length(p_query)>100 then raise exception 'Invalid administrator query' using errcode='22023';end if;
  if p_resource='overview' then
    select jsonb_build_object('restaurants',(select count(*) from public.restaurants),'activeRestaurants',(select count(*) from public.restaurants where is_active),
      'paidSubscriptions',(select count(*) from public.plan_subscriptions where paid_until>now()),
      'monthlyPaise',(select coalesce(sum(monthly_paise),0) from public.plan_subscriptions where paid_until>now() and status='active' and not renewal_cancelled),
      'newQueries',(select count(*) from public.contact_messages where status='new'),'openIncidents',(select count(*) from public.platform_incidents where status<>'resolved'),
      'pendingOperations',(select count(*) from public.platform_operations where state in ('reserved','pending')),
      'capturedPaise',(select coalesce(sum(amount_paise-refunded_paise),0) from public.platform_payment_ledger),
      'recentRestaurants',(select coalesce(jsonb_agg(x),'[]') from(select id,name,slug,tier,is_active,created_at from public.restaurants order by created_at desc limit 8)x),
      'trend',(select jsonb_agg(x order by x.day) from(select day::date as day,(select count(*) from public.restaurants where created_at>=day and created_at<day+interval '1 day') as restaurants
        from generate_series(current_date-13,current_date,interval '1 day')day)x),
      'health',(select coalesce(jsonb_agg(x),'[]') from(select distinct on(service) service,status,summary,latency_ms,checked_at from public.platform_health_checks order by service,checked_at desc)x),
      'activity',(select coalesce(jsonb_agg(x),'[]') from(select id,created_at,action,target_id,reason,actor_id from public.platform_audit order by created_at desc limit 6)x)) into result;
  elsif p_resource='restaurants' then
    select count(*) into total from public.restaurants r where (p_query='' or strpos(lower(r.name||' '||r.slug),lower(p_query))>0)
      and (p_filter='' or p_filter=r.tier::text or (p_filter='suspended' and not r.is_active));
    select coalesce(jsonb_agg(x),'[]') into rows from(select r.id,r.name,r.slug,r.owner_id,u.email as owner_email,r.tier,r.is_active,r.created_at,r.currency,
      (select status from public.plan_subscriptions where restaurant_id=r.id order by created_at desc limit 1) as billing_status
      from public.restaurants r left join auth.users u on u.id=r.owner_id where(p_query='' or strpos(lower(r.name||' '||r.slug),lower(p_query))>0)
      and(p_filter='' or p_filter=r.tier::text or(p_filter='suspended' and not r.is_active)) order by r.created_at desc limit 30 offset offset_rows)x;
    result:=jsonb_build_object('rows',rows,'total',total);
  elsif p_resource='subscriptions' then
    select count(*) into total from public.plan_subscriptions s join public.restaurants r on r.id=s.restaurant_id
      where(p_query='' or strpos(lower(r.name||' '||coalesce(s.provider_subscription_id,'')),lower(p_query))>0) and(p_filter='' or s.status=p_filter or s.plan_key=p_filter);
    select coalesce(jsonb_agg(x),'[]') into rows from(select s.*,r.name as restaurant_name,r.slug from public.plan_subscriptions s join public.restaurants r on r.id=s.restaurant_id
      where(p_query='' or strpos(lower(r.name||' '||coalesce(s.provider_subscription_id,'')),lower(p_query))>0) and(p_filter='' or s.status=p_filter or s.plan_key=p_filter)
      order by s.created_at desc limit 30 offset offset_rows)x;result:=jsonb_build_object('rows',rows,'total',total);
  elsif p_resource='plans' then
    select jsonb_build_object('rows',(select coalesce(jsonb_agg(p order by created_at desc),'[]') from public.platform_plan_versions p)) into result;
  elsif p_resource='inbox' then
    select count(*) into total from public.contact_messages where(p_query='' or strpos(lower(name||' '||email||' '||subject),lower(p_query))>0) and(p_filter='' or status=p_filter);
    select coalesce(jsonb_agg(x),'[]') into rows from(select id,name,email,subject,status,assigned_to,created_at,updated_at from public.contact_messages
      where(p_query='' or strpos(lower(name||' '||email||' '||subject),lower(p_query))>0) and(p_filter='' or status=p_filter) order by created_at desc limit 30 offset offset_rows)x;
    result:=jsonb_build_object('rows',rows,'total',total);
  elsif p_resource='refunds' then
    select count(*) into total from public.platform_operations o where action='refund' and(p_filter='' or state=p_filter);
    select coalesce(jsonb_agg(x),'[]') into rows from(select o.*,r.name as restaurant_name from public.platform_operations o join public.restaurants r on r.id=o.restaurant_id
      where o.action='refund' and(p_filter='' or o.state=p_filter) order by o.created_at desc limit 30 offset offset_rows)x;result:=jsonb_build_object('rows',rows,'total',total);
  elsif p_resource='activity' then
    if p_filter='events' then
      select count(*) into total from public.platform_events where p_query='' or strpos(lower(code||' '||service),lower(p_query))>0;
      select coalesce(jsonb_agg(x),'[]') into rows from(select * from public.platform_events where p_query='' or strpos(lower(code||' '||service),lower(p_query))>0 order by created_at desc limit 30 offset offset_rows)x;
    else
      select count(*) into total from public.platform_audit where p_query='' or strpos(lower(action||' '||coalesce(target_id,'')),lower(p_query))>0;
      select coalesce(jsonb_agg(x),'[]') into rows from(select * from public.platform_audit where p_query='' or strpos(lower(action||' '||coalesce(target_id,'')),lower(p_query))>0 order by created_at desc limit 30 offset offset_rows)x;
    end if;result:=jsonb_build_object('rows',rows,'total',total);
  elsif p_resource='health' then
    select jsonb_build_object('checks',(select coalesce(jsonb_agg(x),'[]') from(select distinct on(service) * from public.platform_health_checks order by service,checked_at desc)x),
      'incidents',(select coalesce(jsonb_agg(x),'[]') from(select * from public.platform_incidents order by created_at desc limit 50)x),
      'history',(select coalesce(jsonb_agg(x),'[]') from(select service,status,checked_at,latency_ms from public.platform_health_checks where checked_at>now()-interval '24 hours' order by checked_at desc limit 300)x)) into result;
  else raise exception 'Unknown administrator resource' using errcode='22023';end if;
  insert into public.platform_audit(actor_id,action,details)values(p_actor,'view.'||p_resource,jsonb_build_object('page',p_page));
  return result||jsonb_build_object('page',p_page,'pageSize',30,'loadedAt',now());
end $$;

create or replace function public.platform_detail(p_actor uuid,p_kind text,p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if p_kind='restaurant' then
    select to_jsonb(r)||jsonb_build_object('owner_email',u.email,'subscriptions',(select coalesce(jsonb_agg(s order by s.created_at desc),'[]') from public.plan_subscriptions s where s.restaurant_id=r.id))
      into result from public.restaurants r left join auth.users u on u.id=r.owner_id where r.id=p_id;
  elsif p_kind='contact' then
    select to_jsonb(c)-'ip_address'||jsonb_build_object('notes',(select coalesce(jsonb_agg(n order by n.created_at desc),'[]')from public.platform_contact_notes n where n.message_id=c.id)) into result from public.contact_messages c where id=p_id;
  elsif p_kind='incident' then
    select to_jsonb(i)||jsonb_build_object('updates',(select coalesce(jsonb_agg(u order by u.created_at desc),'[]')from public.platform_incident_updates u where u.incident_id=i.id)) into result from public.platform_incidents i where id=p_id;
  elsif p_kind='subscription' then
    select jsonb_build_object('subscription',s,'operations',(select coalesce(jsonb_agg(o order by o.created_at desc),'[]')from public.platform_operations o where o.subscription_id=s.id)) into result from public.plan_subscriptions s where id=p_id;
  else raise exception 'Unknown detail type' using errcode='22023';end if;
  if result is null then raise exception 'Record not found' using errcode='P0002';end if;
  insert into public.platform_audit(actor_id,action,target_id) values(p_actor,'view.'||p_kind,p_id::text);
  return result;
end $$;

create or replace function public.platform_action(p_actor uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;r uuid;s public.plan_subscriptions;v public.platform_plan_versions;o public.platform_operations;
  reason text:=trim(coalesce(p_data->>'reason',''));before_data jsonb;target_uuid uuid;fresh boolean:=false;remaining bigint;
begin
  if p_actor is null then raise exception 'Administrator required' using errcode='42501';end if;
  if length(reason) not between 5 and 500 then raise exception 'A reason of 5 to 500 characters is required' using errcode='22023';end if;
  if p_action='restaurant_status' then
    target_uuid:=(p_data->>'id')::uuid;select jsonb_build_object('is_active',is_active) into before_data from public.restaurants where restaurants.id=target_uuid;
    if before_data is null then raise exception 'Restaurant not found' using errcode='P0002';end if;
    update public.restaurants set is_active=(p_data->>'active')::boolean where restaurants.id=target_uuid returning jsonb_build_object('id',restaurants.id,'is_active',is_active) into result;r:=target_uuid;
  elsif p_action='contact_update' then
    target_uuid:=(p_data->>'id')::uuid;
    if p_data->>'status' not in('new','open','resolved','spam') then raise exception 'Invalid message status' using errcode='22023';end if;
    select jsonb_build_object('status',status,'assigned_to',assigned_to) into before_data from public.contact_messages where contact_messages.id=target_uuid;
    update public.contact_messages set status=p_data->>'status',assigned_to=case when (p_data->>'assign_to_me')::boolean then p_actor else assigned_to end,updated_at=now()
      where contact_messages.id=target_uuid returning jsonb_build_object('id',contact_messages.id,'status',status,'assigned_to',assigned_to) into result;
    if result is null then raise exception 'Message not found' using errcode='P0002';end if;
    if length(trim(coalesce(p_data->>'note','')))>0 then
      if length(p_data->>'note')>2000 then raise exception 'Note is too long' using errcode='22023';end if;
      insert into public.platform_contact_notes(message_id,actor_id,note)values(target_uuid,p_actor,trim(p_data->>'note'));
    end if;
  elsif p_action='publish_plan' then
    if p_data->>'plan' not in('standard','premium') or (p_data->>'monthly_paise')::integer not between 100 and 10000000 or (p_data->>'setup_paise')::integer not between 0 and 10000000
      or p_data->>'provider_plan_id' !~ '^plan_[A-Za-z0-9]+$' then raise exception 'Invalid pricing version' using errcode='22023';end if;
    perform pg_advisory_xact_lock(hashtextextended(p_data->>'plan',903));
    select to_jsonb(p) into before_data from public.platform_plan_versions p where plan_key=p_data->>'plan' and current_version;
    update public.platform_plan_versions set current_version=false where plan_key=p_data->>'plan' and current_version;
    insert into public.platform_plan_versions(plan_key,monthly_paise,setup_paise,provider_plan_id,current_version,created_by)
      values(p_data->>'plan',(p_data->>'monthly_paise')::integer,(p_data->>'setup_paise')::integer,p_data->>'provider_plan_id',true,p_actor) returning to_jsonb(platform_plan_versions) into result;
  elsif p_action='incident_create' then
    if length(p_data->>'title') not between 5 and 140 or p_data->>'severity' not in('minor','major','critical') or p_data->>'service' not in('platform','database','payments','email','workers') then raise exception 'Invalid incident' using errcode='22023';end if;
    insert into public.platform_incidents(title,severity,status,service,description,created_by)
      values(p_data->>'title',p_data->>'severity','investigating',p_data->>'service',reason,p_actor) returning to_jsonb(platform_incidents) into result;
    insert into public.platform_incident_updates(incident_id,actor_id,status,message)values((result->>'id')::uuid,p_actor,'investigating',reason);
  elsif p_action='incident_update' then
    target_uuid:=(p_data->>'id')::uuid;
    if p_data->>'status' not in('investigating','identified','monitoring','resolved') then raise exception 'Invalid incident status' using errcode='22023';end if;
    select to_jsonb(i) into before_data from public.platform_incidents i where i.id=target_uuid;
    update public.platform_incidents set status=p_data->>'status',updated_at=now(),resolved_at=case when p_data->>'status'='resolved' then now() else null end
      where platform_incidents.id=target_uuid returning to_jsonb(platform_incidents) into result;
    if result is null then raise exception 'Incident not found' using errcode='P0002';end if;
    insert into public.platform_incident_updates(incident_id,actor_id,status,message)values(target_uuid,p_actor,p_data->>'status',reason);
  elsif p_action='operation_reserve' then
    select * into s from public.plan_subscriptions where plan_subscriptions.id=(p_data->>'subscription_id')::uuid;
    if not found then raise exception 'Subscription not found' using errcode='P0002';end if;
    r:=s.restaurant_id;perform pg_advisory_xact_lock(hashtextextended(r::text,761));
    select * into o from public.platform_operations where request_key=(p_data->>'request_key')::uuid;
    if found then
      if o.subscription_id<>s.id or o.action<>p_data->>'kind' or o.payload<>p_data->'payload' then raise exception 'Request key is already used' using errcode='23505';end if;
      return to_jsonb(o)||jsonb_build_object('fresh',false);
    end if;
    if p_data->>'kind'='refund' then
      remaining:=(p_data->>'available_paise')::bigint-coalesce((select sum((payload->>'amount_paise')::bigint) from public.platform_operations
        where subscription_id=s.id and action='refund' and payload->>'payment_id'=p_data->'payload'->>'payment_id' and state in('reserved','pending')),0);
      if (p_data->'payload'->>'amount_paise')::bigint not between 1 and remaining then raise exception 'Refund exceeds the refundable amount' using errcode='22023';end if;
    elsif p_data->>'kind'='plan_change' then
      select * into v from public.platform_plan_versions where platform_plan_versions.id=(p_data->'payload'->>'version_id')::uuid and current_version;
      if not found or s.pending_plan_id is not null or s.renewal_cancelled or s.status<>'active' or s.paid_until<=now() then raise exception 'Subscription cannot change plan in this state' using errcode='22023';end if;
      update public.plan_subscriptions set pending_plan_key=v.plan_key,pending_plan_id=p_data->'payload'->>'plan_id',pending_monthly_paise=v.monthly_paise,
        pending_pricing_version=v.id,pending_requested_at=now() where plan_subscriptions.id=s.id;
    elsif p_data->>'kind'<>'cancel' then raise exception 'Unknown billing operation' using errcode='22023';end if;
    insert into public.platform_operations(request_key,actor_id,action,subscription_id,restaurant_id,payload,reason)
      values((p_data->>'request_key')::uuid,p_actor,p_data->>'kind',s.id,r,p_data->'payload',reason) returning to_jsonb(platform_operations)||jsonb_build_object('fresh',true) into result;
  elsif p_action='operation_result' then
    select * into o from public.platform_operations where platform_operations.id=(p_data->>'id')::uuid for update;
    if not found then raise exception 'Operation not found' using errcode='P0002';end if;
    if p_data->>'state' not in('pending','processed','failed') then raise exception 'Invalid operation state' using errcode='22023';end if;
    if o.state='processed' and p_data->>'state'<>'processed' then return to_jsonb(o);end if;
    update public.platform_operations set state=p_data->>'state',provider_id=coalesce(p_data->>'provider_id',provider_id),updated_at=now() where platform_operations.id=o.id returning to_jsonb(platform_operations) into result;
    r:=o.restaurant_id;
    if o.action='plan_change' and p_data->>'state'='failed' then
      update public.plan_subscriptions set pending_plan_key=null,pending_plan_id=null,pending_monthly_paise=null,pending_pricing_version=null,pending_requested_at=null where plan_subscriptions.id=o.subscription_id;
    end if;
    if o.action='refund' and p_data->>'state'='processed' then
      update public.platform_payment_ledger set refunded_paise=least(amount_paise,coalesce((select sum((payload->>'amount_paise')::integer) from public.platform_operations where action='refund' and state='processed' and payload->>'payment_id'=platform_payment_ledger.payment_id),0)) where payment_id=o.payload->>'payment_id';
    end if;
  else raise exception 'Unknown administrator action' using errcode='22023';end if;
  insert into public.platform_audit(actor_id,action,target_id,restaurant_id,reason,details)
    values(p_actor,p_action,coalesce(result->>'id',p_data->>'id'),r,reason,jsonb_build_object('before',before_data,'after',result));
  return result;
end $$;

create or replace function public.platform_record(p_kind text,p_data jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_kind='event' then
    insert into public.platform_events(level,service,code,restaurant_id,details)values(p_data->>'level',left(p_data->>'service',40),left(p_data->>'code',80),(p_data->>'restaurant_id')::uuid,coalesce(p_data->'details','{}'));
  elsif p_kind='health' then
    insert into public.platform_health_checks(service,status,latency_ms,summary)values(p_data->>'service',p_data->>'status',(p_data->>'latency_ms')::integer,left(p_data->>'summary',300));
    delete from public.platform_health_checks where checked_at<now()-interval '30 days';
  else raise exception 'Unknown platform record' using errcode='22023';end if;
end $$;
create or replace function public.platform_database_check()returns boolean language sql security definer set search_path='' as $$select exists(select 1 from public.restaurants) or true;$$;

create or replace function public.platform_refund_event(p_refund jsonb,p_key_id text)returns void language plpgsql security definer set search_path='' as $$
declare o public.platform_operations;s public.plan_subscriptions;next_state text;refunded integer;
begin
  select * into o from public.platform_operations where action='refund' and(provider_id=p_refund->>'id' or id::text=p_refund->'notes'->>'platform_operation_id');
  if not found then return;end if;
  select * into s from public.plan_subscriptions where id=o.subscription_id;
  perform pg_advisory_xact_lock(hashtextextended(s.restaurant_id::text,761));
  select * into o from public.platform_operations where id=o.id for update;
  if s.account_key_id<>p_key_id or o.payload->>'payment_id'<>p_refund->>'payment_id' or (o.payload->>'amount_paise')::integer<>(p_refund->>'amount')::integer then raise exception 'Refund association mismatch' using errcode='22023';end if;
  next_state:=case p_refund->>'status' when 'processed' then 'processed' when 'failed' then 'failed' else 'pending' end;
  if o.state='processed' then return;end if;
  update public.platform_operations set state=next_state,provider_id=p_refund->>'id',updated_at=now() where id=o.id;
  if next_state='processed' then
    select coalesce(sum((payload->>'amount_paise')::integer),0) into refunded from public.platform_operations where action='refund' and state='processed' and payload->>'payment_id'=o.payload->>'payment_id';
    update public.platform_payment_ledger set refunded_paise=least(amount_paise,refunded) where payment_id=o.payload->>'payment_id';
    if refunded>=(o.payload->>'payment_amount_paise')::integer and s.last_payment_id=o.payload->>'payment_id' then
      perform pg_advisory_xact_lock(hashtextextended(s.restaurant_id::text,761));
      update public.plan_subscriptions set paid_until=least(paid_until,now()),revoked_payment_id=o.payload->>'payment_id' where id=s.id;
      perform public.plan_refresh_entitlement(s.restaurant_id);
    end if;
  end if;
  insert into public.platform_audit(action,target_id,restaurant_id,reason,details) values('refund.provider_'||next_state,o.id::text,o.restaurant_id,'Signed Razorpay webhook reconciled the refund.',jsonb_build_object('provider_id',p_refund->>'id'));
end $$;

create or replace function public.platform_billing_event()returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or old.status is distinct from new.status or old.paid_count is distinct from new.paid_count or old.pending_plan_id is distinct from new.pending_plan_id then
    insert into public.platform_events(level,service,code,restaurant_id,details) values(case when new.status in('halted','pending','failed')then 'warning' else 'info' end,'payments','subscription_'||new.status,new.restaurant_id,
      jsonb_build_object('subscription_id',new.id,'plan',new.plan_key,'paid_count',new.paid_count,'pending_plan',new.pending_plan_key));
  end if;return new;
end $$;
drop trigger if exists platform_billing_event on public.plan_subscriptions;
create trigger platform_billing_event after insert or update on public.plan_subscriptions for each row execute function public.platform_billing_event();

revoke all on function public.plan_billing_action_base(text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.platform_billing_event() from public,anon,authenticated,service_role;
revoke all on function public.platform_refund_event(jsonb,text) from public,anon,authenticated;
grant execute on function public.platform_refund_event(jsonb,text) to service_role;
revoke all on function public.platform_operation_lookup(uuid) from public,anon,authenticated;
grant execute on function public.platform_operation_lookup(uuid) to service_role;
revoke all on function public.plan_billing_action(text,jsonb),public.platform_catalog(),public.platform_read(uuid,text,text,text,integer),public.platform_detail(uuid,text,uuid),public.platform_action(uuid,text,jsonb),public.platform_record(text,jsonb),public.platform_database_check() from public,anon,authenticated;
grant execute on function public.plan_billing_action(text,jsonb),public.platform_catalog(),public.platform_read(uuid,text,text,text,integer),public.platform_detail(uuid,text,uuid),public.platform_action(uuid,text,jsonb),public.platform_record(text,jsonb),public.platform_database_check() to service_role;
commit;
