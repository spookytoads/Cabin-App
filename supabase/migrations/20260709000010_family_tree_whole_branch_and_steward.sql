-- Reach is now WHOLE BRANCH: a ticked person can edit everyone below them, all
-- the way down (not just direct children). Plus a "cabin steward" flag that
-- lets a node edit ANY booking (like the app owner, but without the Private tab).
-- (Already applied to the Supabase project; kept here for the record.)
alter table public.family_tree add column if not exists can_edit_all boolean not null default false;

create or replace function public.can_manage_booking_name(gname text)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive me as (
    select public.norm_name(coalesce(auth.jwt() ->> 'email', '')) as e,
           (select public.norm_name(full_name) from public.profiles where id = auth.uid()) as d
  ),
  mine as ( -- tree nodes that identify the caller (by email, or by name if no emails)
    select ft.id, ft.name, ft.can_edit_children, ft.can_edit_all
    from public.family_tree ft, me
    where (me.e <> '' and exists (select 1 from unnest(ft.emails) x where public.norm_name(x) = me.e))
       or (coalesce(array_length(ft.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(ft.name) = me.d)
  ),
  roots as (select id from mine where can_edit_children),
  branch as ( -- every descendant of a ticked node, all levels down
    select c.id, c.name from public.family_tree c where c.parent_id in (select id from roots)
    union all
    select c.id, c.name from public.family_tree c join branch b on c.parent_id = b.id
  )
  select
       exists (select 1 from mine where can_edit_all)                                        -- cabin steward: any booking
    or exists (select 1 from mine where public.norm_name(name) = public.norm_name(gname))    -- your own node's stays
    or exists (select 1 from branch where public.norm_name(name) = public.norm_name(gname)); -- anyone below a ticked node
$$;
revoke all on function public.can_manage_booking_name(text) from public, anon;
grant execute on function public.can_manage_booking_name(text) to authenticated;

create or replace function public.my_manageable_names()
returns setof text language sql stable security definer set search_path = public as $$
  with recursive me as (
    select public.norm_name(coalesce(auth.jwt() ->> 'email', '')) as e,
           (select public.norm_name(full_name) from public.profiles where id = auth.uid()) as d
  ),
  mine as (
    select ft.id, ft.name, ft.can_edit_children
    from public.family_tree ft, me
    where (me.e <> '' and exists (select 1 from unnest(ft.emails) x where public.norm_name(x) = me.e))
       or (coalesce(array_length(ft.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(ft.name) = me.d)
  ),
  roots as (select id from mine where can_edit_children),
  branch as (
    select c.id, c.name from public.family_tree c where c.parent_id in (select id from roots)
    union all
    select c.id, c.name from public.family_tree c join branch b on c.parent_id = b.id
  )
  select name from mine
  union
  select name from branch;
$$;
revoke all on function public.my_manageable_names() from public, anon;
grant execute on function public.my_manageable_names() to authenticated;

-- True if the caller may edit EVERY booking: the app owner, or a cabin steward.
create or replace function public.can_edit_any_booking()
returns boolean language sql stable security definer set search_path = public as $$
  with me as (
    select public.norm_name(coalesce(auth.jwt() ->> 'email', '')) as e,
           (select public.norm_name(full_name) from public.profiles where id = auth.uid()) as d
  )
  select public.is_owner()
      or exists (
        select 1 from public.family_tree ft, me
        where ft.can_edit_all
          and ( (me.e <> '' and exists (select 1 from unnest(ft.emails) x where public.norm_name(x) = me.e))
                or (coalesce(array_length(ft.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(ft.name) = me.d) )
      );
$$;
revoke all on function public.can_edit_any_booking() from public, anon;
grant execute on function public.can_edit_any_booking() to authenticated;
