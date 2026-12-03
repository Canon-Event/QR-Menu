-- Apply before phase-table-access.sql and before deploying the API routes.
begin;

create table if not exists public.request_rate_limits (
  key text primary key,
  bucket bigint,
  current_count integer not null default 0,
  previous_count integer not null default 0,
  attempts timestamptz[] not null default '{}',
  blocked_until timestamptz,
  expires_at timestamptz not null default 'infinity'
);
create index if not exists request_rate_expiry on public.request_rate_limits(expires_at);
alter table public.request_rate_limits enable row level security;
revoke all on public.request_rate_limits from public, anon, authenticated, service_role;

-- Returns zero when allowed, or the seconds until another attempt can be made.
-- A positive cooldown selects the exact log. A check without recording only
-- reads the existing cooldown (used before checking a staff code).
create or replace function public.request_rate_take(
  p_key text, p_limit integer, p_window integer, p_cooldown integer default 0, p_record boolean default true
) returns integer language plpgsql security definer set search_path='' as $$
declare
  state public.request_rate_limits;
  checked_at timestamptz;
  window_size interval;
  epoch_seconds numeric;
  bucket_number bigint;
  elapsed numeric;
  credits integer;
  wait_seconds numeric;
begin
  if p_key is null or length(p_key) not between 1 and 180
     or p_limit is null or p_limit not between 1 and 100000
     or p_window is null or p_window not between 1 and 86400
     or p_cooldown is null or p_cooldown not between 0 and 86400
     or (p_cooldown > 0 and p_limit > 100) or p_record is null then
    raise exception 'Invalid rate limit rule' using errcode='22023';
  end if;

  loop
    select * into state from public.request_rate_limits where key=p_key for update;
    exit when found;
    if not p_record then return 0; end if;
    insert into public.request_rate_limits(key) values(p_key)
      on conflict do nothing returning * into state;
    exit when found;
    -- A concurrent request created the row. Lock and read it before counting.
  end loop;
  -- Read the clock after taking the row lock, so waiters see the updated state.
  checked_at := clock_timestamp();
  window_size := make_interval(secs=>p_window);

  if state.blocked_until > checked_at then
    return greatest(1,ceil(extract(epoch from state.blocked_until-checked_at))::integer);
  end if;
  if not p_record then return 0; end if;

  if p_cooldown > 0 then
    select coalesce(array_agg(attempt order by attempt), '{}') into state.attempts
      from unnest(state.attempts) as log(attempt) where attempt > checked_at-window_size;
    if cardinality(state.attempts) >= p_limit then
      state.blocked_until := greatest(checked_at+make_interval(secs=>p_cooldown),
        state.attempts[cardinality(state.attempts)-p_limit+1]+window_size);
      update public.request_rate_limits set blocked_until=state.blocked_until,
        expires_at=greatest(expires_at,state.blocked_until) where key=p_key;
      return greatest(1,ceil(extract(epoch from state.blocked_until-checked_at))::integer);
    end if;
    update public.request_rate_limits set attempts=array_append(state.attempts,checked_at),
      blocked_until=null, expires_at=checked_at+window_size where key=p_key;
    return 0;
  end if;

  epoch_seconds := extract(epoch from checked_at);
  bucket_number := floor(epoch_seconds/p_window);
  elapsed := epoch_seconds-bucket_number*p_window;
  if state.bucket is distinct from bucket_number then
    state.previous_count := case when state.bucket=bucket_number-1 then state.current_count else 0 end;
    state.current_count := 0;
  end if;
  credits := p_limit-state.current_count-1;
  if state.previous_count*(p_window-elapsed) > credits::numeric*p_window then
    if credits >= 0 then
      wait_seconds := p_window-elapsed-credits::numeric*p_window/state.previous_count;
    else
      -- The current count alone is full. Wait for the next window and for
      -- enough of that count (then the previous count) to age out.
      wait_seconds := p_window-elapsed + greatest(0,p_window-(p_limit-1)::numeric*p_window/state.current_count);
    end if;
    return greatest(1,ceil(wait_seconds)::integer);
  end if;
  update public.request_rate_limits set bucket=bucket_number, current_count=state.current_count+1,
    previous_count=state.previous_count, expires_at=to_timestamp((bucket_number+2)*p_window)
    where key=p_key;
  return 0;
end $$;

-- The server sends its rules together. Always lock in key order. Stop after
-- the first denial so an exhausted IP cannot consume other subjects' budgets.
create or replace function public.request_rate_apply(p_rules jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  rule record;
  retry integer := 0;
begin
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' then
    raise exception 'Invalid rate limit rules' using errcode='22023';
  end if;
  if jsonb_array_length(p_rules) not between 1 and 5 then
    raise exception 'Invalid rate limit rule count' using errcode='22023';
  end if;
  for rule in select * from jsonb_to_recordset(p_rules)
    as rules(key text, "limit" integer, "window" integer, cooldown integer) order by key collate "C"
  loop
    retry := public.request_rate_take(rule.key,rule."limit",rule."window",coalesce(rule.cooldown,0));
    exit when retry > 0;
  end loop;

  -- Reap expired rows in small batches. Skip live transactions and finish
  -- without taking any further quota locks.
  delete from public.request_rate_limits where key in (
    select key from public.request_rate_limits where expires_at < statement_timestamp()
    order by expires_at limit 32 for update skip locked
  );
  return retry;
end $$;

revoke all on function public.request_rate_take(text,integer,integer,integer,boolean) from public, anon, authenticated, service_role;
revoke all on function public.request_rate_apply(jsonb) from public, anon, authenticated;
grant execute on function public.request_rate_apply(jsonb) to service_role;
commit;
