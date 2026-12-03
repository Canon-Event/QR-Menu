-- Apply after schema.sql and phase-rate-limiting.sql. No existing subscriptions are deleted.
begin;
create table if not exists public.plan_subscriptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  plan_key text not null check (plan_key in ('standard','premium')),
  tier integer not null check (tier in (2,3)),
  account_key_id text not null,
  provider_plan_id text not null,
  provider_subscription_id text unique,
  status text not null default 'creating' check (status in ('creating','created','authenticated','active','pending','halted','paused','cancelled','completed','expired','failed')),
  paid_until timestamptz,
  paid_count integer not null default 0,
  last_payment_id text,
  renewal_cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);
create unique index if not exists plan_one_running_subscription on public.plan_subscriptions(restaurant_id)
  where status not in ('cancelled','completed','expired','failed');
create index if not exists plan_subscription_sync on public.plan_subscriptions(synced_at);
alter table public.plan_subscriptions enable row level security;
revoke all on public.plan_subscriptions from public,anon,authenticated;
grant select on public.plan_subscriptions to service_role;

-- RLS on restaurants allows profile edits. Billing tier must never be a client-editable field.
create or replace function public.plan_protect_billing() returns trigger language plpgsql set search_path='' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_table_name='subscriptions' then
      raise exception 'Subscription changes require verified billing' using errcode='42501';
    elsif tg_op='INSERT' then
      if new.tier<>1 then raise exception 'A new restaurant starts on Free' using errcode='42501'; end if;
    elsif new.tier is distinct from old.tier then
      raise exception 'Plan changes require verified billing' using errcode='42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists plan_protect_restaurant_tier on public.restaurants;
create trigger plan_protect_restaurant_tier before insert or update on public.restaurants for each row execute function public.plan_protect_billing();
drop trigger if exists plan_protect_subscription_records on public.subscriptions;
create trigger plan_protect_subscription_records before insert or update on public.subscriptions for each row execute function public.plan_protect_billing();

create or replace function public.plan_refresh_entitlement(p_restaurant_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  -- Keep all transitions for a restaurant under the same transaction lock.
  perform pg_advisory_xact_lock(hashtextextended(p_restaurant_id::text,761));
  if exists(select 1 from public.plan_subscriptions where restaurant_id=p_restaurant_id) then
    update public.restaurants set tier=coalesce((select max(tier) from public.plan_subscriptions
      where restaurant_id=p_restaurant_id and paid_until>now()),1) where id=p_restaurant_id;
    update public.subscriptions s set status=case when p.paid_until>now() then 'active'
      when p.status in ('cancelled','completed','expired','failed') then 'cancelled' else 'past_due' end,
      ends_at=p.paid_until
      from public.plan_subscriptions p where s.id=p.id and p.restaurant_id=p_restaurant_id;
  end if;
end $$;

-- Server-only atomic reservations, provider attachments and verified entitlement updates.
create or replace function public.plan_billing_action(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  r uuid;
  s public.plan_subscriptions;
  fresh boolean := false;
  new_status text;
  through timestamptz;
begin
  if p_action='find' then
    select * into s from public.plan_subscriptions where provider_subscription_id=p_data->>'subscription_id';
    return to_jsonb(s);
  end if;
  if p_action='get' then
    select * into s from public.plan_subscriptions where id=(p_data->>'id')::uuid;
    return to_jsonb(s);
  end if;
  r := (p_data->>'restaurant_id')::uuid;
  if r is null then raise exception 'Restaurant is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(r::text,761));
  if not exists(select 1 from public.restaurants where id=r) then raise exception 'Restaurant not found' using errcode='22023'; end if;
  if p_action='current' or p_action='reserve' then
    perform public.plan_refresh_entitlement(r);
    select * into s from public.plan_subscriptions where restaurant_id=r
      and (status not in ('cancelled','completed','expired','failed') or paid_until>now())
      order by created_at desc limit 1 for update;
    if p_action='current' then return to_jsonb(s); end if;
    if not found then
      if exists(select 1 from public.restaurants where id=r and tier>1)
        and not exists(select 1 from public.plan_subscriptions where restaurant_id=r) then
        raise exception 'An existing paid tier needs reconciliation' using errcode='23505';
      end if;
      if exists(select 1 from public.subscriptions legacy where legacy.restaurant_id=r
        and legacy.razorpay_sub_id is not null and legacy.status='active'
        and not exists(select 1 from public.plan_subscriptions p where p.id=legacy.id)) then
        raise exception 'An existing subscription needs reconciliation' using errcode='23505';
      end if;
      if p_data->>'plan' not in ('standard','premium') or p_data->>'key_id' is null or p_data->>'plan_id' is null then
        raise exception 'Invalid plan' using errcode='22023';
      end if;
      insert into public.plan_subscriptions(restaurant_id,plan_key,tier,account_key_id,provider_plan_id)
        values(r,p_data->>'plan',case when p_data->>'plan'='premium' then 3 else 2 end,p_data->>'key_id',p_data->>'plan_id') returning * into s;
      fresh:=true;
    end if;
    return to_jsonb(s)||jsonb_build_object('fresh',fresh);
  end if;
  select * into s from public.plan_subscriptions where id=(p_data->>'id')::uuid and restaurant_id=r for update;
  if not found then raise exception 'Subscription not found' using errcode='22023'; end if;
  if p_action='attach' then
    if s.provider_subscription_id is not null and s.provider_subscription_id<>p_data->>'subscription_id' then
      raise exception 'Subscription already attached' using errcode='23505';
    end if;
    if s.status<>'creating' and s.provider_subscription_id is null then raise exception 'Invalid checkout state' using errcode='22023'; end if;
    update public.plan_subscriptions set provider_subscription_id=p_data->>'subscription_id',
      status=case when status='creating' then 'created' else status end where id=s.id returning * into s;
  elsif p_action='failed' then
    update public.plan_subscriptions set status='failed' where id=s.id and status='creating' and provider_subscription_id is null;
  elsif p_action='cancelled_renewal' then
    update public.plan_subscriptions set renewal_cancelled=true where id=s.id returning * into s;
  elsif p_action='apply' then
    new_status:=p_data->>'status';
    if new_status not in ('created','authenticated','active','pending','halted','paused','cancelled','completed','expired') then
      raise exception 'Invalid provider state' using errcode='22023';
    end if;
    -- Terminal states cannot be undone by an older concurrently fetched response.
    if s.status in ('cancelled','completed','expired') then new_status:=s.status; end if;
    through:=s.paid_until;
    if (p_data->>'paid_until') is not null then through:=greatest(through,to_timestamp((p_data->>'paid_until')::bigint)); end if;
    if p_data->>'revoked_payment_id'=s.last_payment_id then through:=least(through,now()); end if;
    update public.plan_subscriptions set status=new_status,paid_until=through,
      paid_count=greatest(paid_count,coalesce((p_data->>'paid_count')::integer,0)),
      last_payment_id=case when coalesce((p_data->>'paid_until')::bigint,0)>=coalesce(extract(epoch from paid_until),0)
        then coalesce(p_data->>'payment_id',last_payment_id) else last_payment_id end,
      synced_at=now() where id=s.id returning * into s;
    if s.provider_subscription_id is not null then
      insert into public.subscriptions(id,restaurant_id,tier,status,razorpay_sub_id,ends_at)
        values(s.id,r,s.tier,'past_due',s.provider_subscription_id,s.paid_until)
        on conflict(id) do update set ends_at=excluded.ends_at;
    end if;
    perform public.plan_refresh_entitlement(r);
  else raise exception 'Unknown subscription action' using errcode='22023';
  end if;
  return to_jsonb(s);
end $$;

create or replace function public.plan_expire_entitlements() returns integer
language plpgsql security definer set search_path='' as $$
declare r record; total integer:=0;
begin
  for r in select distinct p.restaurant_id from public.plan_subscriptions p join public.restaurants x on x.id=p.restaurant_id
    where x.tier>1 and not exists(select 1 from public.plan_subscriptions a where a.restaurant_id=p.restaurant_id and a.paid_until>now())
    limit 500
  loop
    perform public.plan_refresh_entitlement(r.restaurant_id);total:=total+1;
  end loop;
  return total;
end $$;
revoke all on function public.plan_protect_billing() from public,anon,authenticated;
revoke all on function public.plan_refresh_entitlement(uuid) from public,anon,authenticated,service_role;
revoke all on function public.plan_billing_action(text,jsonb) from public,anon,authenticated;
revoke all on function public.plan_expire_entitlements() from public,anon,authenticated;
grant execute on function public.plan_billing_action(text,jsonb),public.plan_expire_entitlements() to service_role;
commit;
