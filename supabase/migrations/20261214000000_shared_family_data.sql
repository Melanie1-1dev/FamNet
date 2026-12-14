-- Phase 1 (additive): shared family ownership and records.
-- This migration does not modify or remove existing tables or browser data.
-- Existing localStorage records remain untouched until a user confirms import.

create extension if not exists pgcrypto;

create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  currency text not null default 'RWF',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'parent', 'child', 'viewer')),
  display_name text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (family_id, user_id)
);

create table if not exists public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  code_hash text not null unique,
  role text not null default 'child' check (role in ('parent', 'child', 'viewer')),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Generic record storage lets the current app entity shapes move together
-- without dropping or rewriting the user's existing localStorage data.
create table if not exists public.family_records (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  entity_type text not null check (length(trim(entity_type)) > 0),
  data jsonb not null default '{}'::jsonb,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (family_id, entity_type, id)
);

create index if not exists family_members_user_idx on public.family_members(user_id, family_id);
create index if not exists family_invites_family_expiry_idx on public.family_invites(family_id, expires_at);
create index if not exists family_records_family_type_idx on public.family_records(family_id, entity_type, created_at desc);

create or replace function public.has_family_role(p_family_id uuid, p_roles text[])
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.family_members m
    where m.family_id = p_family_id
      and m.user_id = auth.uid()
      and m.role = any(p_roles)
  );
$$;

create or replace function public.create_family(p_name text, p_currency text default 'RWF')
returns public.families
language plpgsql security definer
set search_path = public
as $$
declare f public.families;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  insert into public.families(name, currency, created_by)
  values (trim(p_name), coalesce(nullif(trim(p_currency), ''), 'RWF'), auth.uid())
  returning * into f;
  insert into public.family_members(family_id, user_id, role, created_by)
  values (f.id, auth.uid(), 'admin', auth.uid());
  return f;
end;
$$;

create or replace function public.create_family_invite(p_family_id uuid, p_role text default 'child', p_hours integer default 168)
returns text
language plpgsql security definer
set search_path = public
as $$
declare raw_code text := encode(gen_random_bytes(24), 'hex');
begin
  if not public.has_family_role(p_family_id, array['admin','parent']) then
    raise exception 'Only admins and parents can invite members';
  end if;
  if p_role not in ('parent','child','viewer') then raise exception 'Invalid invite role'; end if;
  insert into public.family_invites(family_id, code_hash, role, expires_at, created_by)
  values (p_family_id, encode(digest(raw_code, 'sha256'), 'hex'), p_role,
          now() + make_interval(hours => greatest(1, least(p_hours, 720))), auth.uid());
  return raw_code;
end;
$$;

create or replace function public.accept_family_invite(p_code text, p_display_name text default null)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare i public.family_invites;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  select * into i from public.family_invites
  where code_hash = encode(digest(p_code, 'sha256'), 'hex')
    and accepted_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Invite code is invalid, expired, or already used'; end if;
  insert into public.family_members(family_id, user_id, role, display_name, created_by)
  values (i.family_id, auth.uid(), i.role, nullif(trim(p_display_name), ''), i.created_by)
  on conflict (family_id, user_id) do nothing;
  update public.family_invites set accepted_by = auth.uid(), accepted_at = now(), updated_at = now()
  where id = i.id;
  return i.family_id;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public
as $$ begin new.updated_at = now(); return new; end; $$;

revoke all on function public.has_family_role(uuid, text[]) from public;
grant execute on function public.has_family_role(uuid, text[]) to authenticated;
revoke all on function public.create_family(text, text) from public;
grant execute on function public.create_family(text, text) to authenticated;
revoke all on function public.create_family_invite(uuid, text, integer) from public;
grant execute on function public.create_family_invite(uuid, text, integer) to authenticated;
revoke all on function public.accept_family_invite(text, text) from public;
grant execute on function public.accept_family_invite(text, text) to authenticated;

alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;
alter table public.family_records enable row level security;

drop policy if exists families_member_read on public.families;
create policy families_member_read on public.families for select to authenticated
  using (public.has_family_role(id, array['admin','parent','child','viewer']));
drop policy if exists families_parent_update on public.families;
create policy families_parent_update on public.families for update to authenticated
  using (public.has_family_role(id, array['admin','parent']))
  with check (public.has_family_role(id, array['admin','parent']));

drop policy if exists family_members_member_read on public.family_members;
create policy family_members_member_read on public.family_members for select to authenticated
  using (public.has_family_role(family_id, array['admin','parent','child','viewer']));
drop policy if exists family_members_admin_manage on public.family_members;
create policy family_members_admin_manage on public.family_members for all to authenticated
  using (public.has_family_role(family_id, array['admin']))
  with check (public.has_family_role(family_id, array['admin']));

drop policy if exists family_invites_parent_read on public.family_invites;
create policy family_invites_parent_read on public.family_invites for select to authenticated
  using (public.has_family_role(family_id, array['admin','parent']));
drop policy if exists family_invites_parent_manage on public.family_invites;
create policy family_invites_parent_manage on public.family_invites for all to authenticated
  using (public.has_family_role(family_id, array['admin','parent']))
  with check (public.has_family_role(family_id, array['admin','parent']));

drop policy if exists family_records_member_read on public.family_records;
create policy family_records_member_read on public.family_records for select to authenticated
  using (public.has_family_role(family_id, array['admin','parent','child','viewer']));
drop policy if exists family_records_member_insert on public.family_records;
create policy family_records_member_insert on public.family_records for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.has_family_role(family_id, array['admin','parent','child'])
    and (entity_type <> 'FamilyRequest' or coalesce(data->>'status', 'pending') = 'pending')
  );
drop policy if exists family_records_parent_update on public.family_records;
create policy family_records_parent_update on public.family_records for update to authenticated
  using (public.has_family_role(family_id, array['admin','parent']))
  with check (public.has_family_role(family_id, array['admin','parent']));
drop policy if exists family_records_child_own_request_update on public.family_records;
create policy family_records_child_own_request_update on public.family_records for update to authenticated
  using (entity_type = 'FamilyRequest' and created_by = auth.uid()
    and coalesce(data->>'status', 'pending') = 'pending'
    and public.has_family_role(family_id, array['child']))
  with check (entity_type = 'FamilyRequest' and created_by = auth.uid()
    and coalesce(data->>'status', 'pending') = 'pending'
    and public.has_family_role(family_id, array['child']));
drop policy if exists family_records_parent_delete on public.family_records;
create policy family_records_parent_delete on public.family_records for delete to authenticated
  using (public.has_family_role(family_id, array['admin','parent']));

drop trigger if exists families_touch_updated_at on public.families;
create trigger families_touch_updated_at before update on public.families
  for each row execute function public.touch_updated_at();
drop trigger if exists family_members_touch_updated_at on public.family_members;
create trigger family_members_touch_updated_at before update on public.family_members
  for each row execute function public.touch_updated_at();
drop trigger if exists family_invites_touch_updated_at on public.family_invites;
create trigger family_invites_touch_updated_at before update on public.family_invites
  for each row execute function public.touch_updated_at();
drop trigger if exists family_records_touch_updated_at on public.family_records;
create trigger family_records_touch_updated_at before update on public.family_records
  for each row execute function public.touch_updated_at();

-- Realtime is opt-in for new tables so sync can be enabled by the app after
-- publication settings are confirmed in the target Supabase project.

