-- Family tree (owner-only): who can edit whose dates.
-- A ticked person may edit the dates of the people DIRECTLY under them.
-- (Already applied to the Supabase project; kept here for the record.)

create table if not exists public.family_tree (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  parent_id uuid references public.family_tree(id) on delete set null,
  can_edit_children boolean not null default false,
  created_at timestamptz default now()
);
alter table public.family_tree enable row level security;

create policy "family_tree owner select" on public.family_tree
  for select to authenticated using (public.is_owner());
create policy "family_tree owner insert" on public.family_tree
  for insert to authenticated with check (public.is_owner());
create policy "family_tree owner update" on public.family_tree
  for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "family_tree owner delete" on public.family_tree
  for delete to authenticated using (public.is_owner());
grant select, insert, update, delete on public.family_tree to authenticated;

-- Consistent name matching (trim + collapse inner spaces + lowercase), so the
-- app's client-side matching and the server's RLS agree on who matches whom.
create or replace function public.norm_name(s text)
returns text language sql immutable set search_path = public as $$
  select lower(regexp_replace(btrim(coalesce(s, '')), '\s+', ' ', 'g'));
$$;

-- True if the caller may manage a booking under name `gname` because they are
-- a ticked parent of a tree node whose name matches `gname` (direct child only).
create or replace function public.can_manage_booking_name(gname text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.family_tree parent
    join public.family_tree child on child.parent_id = parent.id
    join public.profiles me on me.id = auth.uid()
    where parent.can_edit_children = true
      and me.full_name is not null
      and public.norm_name(parent.name) = public.norm_name(me.full_name)
      and public.norm_name(child.name) = public.norm_name(gname)
  );
$$;
revoke all on function public.can_manage_booking_name(text) from public, anon;
grant execute on function public.can_manage_booking_name(text) to authenticated;

-- The set of booking names the caller is allowed to manage via the tree.
-- The app calls this to decide which Edit buttons to show.
create or replace function public.my_manageable_names()
returns setof text language sql stable security definer set search_path = public as $$
  select child.name
  from public.family_tree parent
  join public.family_tree child on child.parent_id = parent.id
  join public.profiles me on me.id = auth.uid()
  where parent.can_edit_children = true
    and me.full_name is not null
    and public.norm_name(parent.name) = public.norm_name(me.full_name);
$$;
revoke all on function public.my_manageable_names() from public, anon;
grant execute on function public.my_manageable_names() to authenticated;

-- Extend booking edit/delete: owner, the creator, a name match, OR a ticked
-- parent of the booking's name in the family tree.
drop policy if exists "edit own or matching bookings" on public.bookings;
create policy "edit own or matching bookings"
  on public.bookings for update to authenticated
  using (
    auth.uid() = user_id or public.is_owner()
    or exists (select 1 from public.profiles p
               where p.id = auth.uid() and p.full_name is not null
                 and public.norm_name(p.full_name) = public.norm_name(guest_name))
    or public.can_manage_booking_name(guest_name)
  )
  with check (
    auth.uid() = user_id or public.is_owner()
    or exists (select 1 from public.profiles p
               where p.id = auth.uid() and p.full_name is not null
                 and public.norm_name(p.full_name) = public.norm_name(guest_name))
    or public.can_manage_booking_name(guest_name)
  );

drop policy if exists "delete own or matching bookings" on public.bookings;
create policy "delete own or matching bookings"
  on public.bookings for delete to authenticated
  using (
    auth.uid() = user_id or public.is_owner()
    or exists (select 1 from public.profiles p
               where p.id = auth.uid() and p.full_name is not null
                 and public.norm_name(p.full_name) = public.norm_name(guest_name))
    or public.can_manage_booking_name(guest_name)
  );
