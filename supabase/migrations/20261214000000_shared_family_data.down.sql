-- Safe rollback for 20261214000000_shared_family_data.sql.
-- Refuses to remove the new schema once it contains any family or record data.
do $$
begin
  if exists (select 1 from public.family_records limit 1)
    or exists (select 1 from public.family_invites limit 1)
    or exists (select 1 from public.family_members limit 1)
    or exists (select 1 from public.families limit 1) then
    raise exception 'Rollback stopped: shared-family tables contain data. Export and explicitly approve data removal first.';
  end if;
end;
$$;

drop policy if exists bills_family_read on public.bills;
drop policy if exists bills_family_insert on public.bills;
drop policy if exists bills_family_update on public.bills;
drop policy if exists bills_family_delete on public.bills;
create policy "Users manage their own bills" on public.bills for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_members') then
      alter publication supabase_realtime drop table public.family_members;
    end if;
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_records') then
      alter publication supabase_realtime drop table public.family_records;
    end if;
  end if;
end;
$$;

drop table public.family_records;
drop table public.family_invites;
drop table public.family_members;
drop table public.families;
drop function public.accept_family_invite(text, text);
drop function public.create_family_invite(uuid, text, integer);
drop function public.create_family(text, text, uuid);
drop function public.has_family_role(uuid, text[]);
drop function public.touch_updated_at();
