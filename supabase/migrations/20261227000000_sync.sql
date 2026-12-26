-- Private server for the optional two-way sync, step S3.
-- Decision: docs/decisions/2026-12-26-optional-two-way-sync.md
--
-- The signed-in owner may read their own rows. Every write goes through save_records. Visitors can do neither.
-- Setup, once per project, after creating the owner's account and turning sign-ups off (SQL editor):
--   insert into public.sync_state (owner) select id from auth.users where email = '<owner email>';
-- Until that is done, nobody can save anything. No app request can do it.

-- Nothing made later is reachable by accident.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;

create table public.sync_state (
  owner uuid primary key references auth.users (id) on delete restrict,
  -- A new or replaced server gets a new ID, so a device never mistakes it for the one it knows.
  copy_id uuid not null unique default gen_random_uuid(),
  -- Raised when record shapes change, so an app that is too old stops syncing.
  format integer not null default 1 check (format > 0),
  change bigint not null default 0 check (change >= 0)
);
create unique index sync_state_one_owner on public.sync_state ((true));

create table public.records (
  owner uuid not null references public.sync_state (owner) on delete restrict,
  -- The record's type, then what makes it unique, such as ["set","2026-12-01","w1",0,1].
  -- JSON.stringify(key) is the record's name in preview-v101/sync-merge.js.
  key jsonb not null,
  -- Null means the record was removed. The row stays, so the other device learns of it.
  value jsonb,
  version integer not null check (version > 0),
  change bigint not null check (change > 0),
  saved_at timestamptz not null default now(),
  primary key (owner, key)
);
create unique index records_by_change on public.records (owner, change);

alter table public.sync_state enable row level security;
alter table public.records enable row level security;
revoke all on public.sync_state, public.records from public, anon, authenticated, service_role;
grant select on public.sync_state, public.records to authenticated;
create policy "Owner reads own state" on public.sync_state for select to authenticated using ((select auth.uid()) = owner);
create policy "Owner reads own records" on public.records for select to authenticated using ((select auth.uid()) = owner);

-- The key a record must have, or null for an unknown type. The app checks the rest with validateBackup.
create function public.sync_key(kind text, value jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when kind in ('workout', 'clearance') then jsonb_build_array(kind, value->'id')
    when kind = 'set' then jsonb_build_array(kind, value->'date', value->'templateId', value->'exerciseIndex', value->'set')
    when kind = 'checkin' then jsonb_build_array(kind, value->'date')
    when kind = 'symptom' then
      jsonb_build_array(kind, value->'date', value->'timepoint', value->'templateId', value->'exerciseIndex')
    when kind = 'link' then jsonb_build_array(kind, value->'from'->'templateId', value->'from'->'exerciseIndex')
    when kind in ('schedule', 'active', 'step') then jsonb_build_array(kind, value->'key')
    when kind = 'setting' and value->>'key' in ('strengthJourneyStartDate', 'progressionStepKg') then
      jsonb_build_array(kind, value->'key')
  end
$$;

-- Saves up to 500 records. Each item is { key, value, expected }: expected is the version the device last saw, 0 if none.
-- Each item is accepted with its new version, or refused by itself with a reason:
--   'version'  someone else changed it first: pull and merge again
--   'invalid'  it is not a record this server can hold
-- Text with half an emoji or a NUL character makes Supabase refuse the whole request, so the app must check for it first.
create function public.save_records(copy uuid, format integer, items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  state public.sync_state;
  item jsonb;
  item_key jsonb;
  item_value jsonb;
  expected integer;
  current integer;
  results jsonb := '[]';
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  -- The lock makes saves take turns. Change numbers then appear in order, and a reader never skips one.
  select * into state from public.sync_state s where s.owner = caller for update;
  if not found then
    raise exception 'This account has no records here.' using errcode = '42501';
  end if;
  if state.copy_id is distinct from save_records.copy then
    raise exception 'This is not the server copy this device knows.' using errcode = 'PT409';
  end if;
  if state.format is distinct from save_records.format then
    raise exception 'This app version cannot save here.' using errcode = 'PT409';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 500 then
    raise exception 'Send a list of at most 500 records.' using errcode = 'PT400';
  end if;

  for item in select * from jsonb_array_elements(items) loop
    current := null;
    item_key := item->'key';
    item_value := nullif(item->'value', 'null');
    expected := case when (item->'expected')::text ~ '^[0-9]{1,9}$' then (item->'expected')::integer end;
    -- "is not true" also refuses anything missing.
    if (expected >= 0 and item ? 'value' and jsonb_typeof(item_key) = 'array'
        and octet_length(item_key::text) <= 500 and case
          when item_value is null then expected > 0
          else jsonb_typeof(item_value) = 'object' and octet_length(item_value::text) <= 524288
            and item_key = public.sync_key(item_key->>0, item_value) and jsonb_typeof(item_key->1) = 'string'
            -- Only a symptom entry may leave out the workout and exercise.
            and (item_key->>0 = 'symptom' or not item_key @> '[null]')
        end) is not true then
      results := results || jsonb_build_object('refused', 'invalid');
      continue;
    end if;

    if expected = 0 then
      insert into public.records as r (owner, key, value, version, change)
        values (caller, item_key, item_value, 1, state.change + 1)
        on conflict do nothing returning r.version into current;
    else
      update public.records r set value = item_value, version = r.version + 1, change = state.change + 1, saved_at = now()
        where r.owner = caller and r.key = item_key and r.version = expected returning r.version into current;
    end if;
    if current is null then
      results := results || jsonb_build_object('refused', 'version');
    else
      state.change := state.change + 1;
      results := results || jsonb_build_object('version', current);
    end if;
  end loop;

  update public.sync_state s set change = state.change where s.owner = caller;
  return jsonb_build_object('change', state.change, 'results', results);
end
$$;
revoke all on function public.sync_key(text, jsonb), public.save_records(uuid, integer, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_records(uuid, integer, jsonb) to authenticated;
