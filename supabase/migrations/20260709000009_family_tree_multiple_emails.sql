-- A household can have more than one login (e.g. Debby AND Mark both book for
-- "Debby & Mark"). Store a list of emails per node; any of them identifies it.
-- (Already applied to the Supabase project; kept here for the record.)
alter table public.family_tree add column if not exists emails text[] not null default '{}';
update public.family_tree
   set emails = array[email]
 where email is not null and coalesce(array_length(emails, 1), 0) = 0;
alter table public.family_tree drop column if exists email;

create or replace function public.can_manage_booking_name(gname text)
returns boolean language sql stable security definer set search_path = public as $$
  with me as (
    select public.norm_name(coalesce(auth.jwt() ->> 'email', '')) as e,
           (select public.norm_name(full_name) from public.profiles where id = auth.uid()) as d
  )
  select exists (
    -- (1) It's your OWN node's name: one of the node's emails is yours (or,
    --     if the node has no emails, your display name matches the node name).
    select 1 from public.family_tree n, me
    where public.norm_name(n.name) = public.norm_name(gname)
      and ( (me.e <> '' and exists (select 1 from unnest(n.emails) x where public.norm_name(x) = me.e))
            or (coalesce(array_length(n.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(n.name) = me.d) )
    union all
    -- (2) You are a ticked parent of a node whose name matches the booking.
    select 1
    from public.family_tree parent
    join public.family_tree child on child.parent_id = parent.id, me
    where parent.can_edit_children = true
      and public.norm_name(child.name) = public.norm_name(gname)
      and ( (me.e <> '' and exists (select 1 from unnest(parent.emails) x where public.norm_name(x) = me.e))
            or (coalesce(array_length(parent.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(parent.name) = me.d) )
  );
$$;
revoke all on function public.can_manage_booking_name(text) from public, anon;
grant execute on function public.can_manage_booking_name(text) to authenticated;

create or replace function public.my_manageable_names()
returns setof text language sql stable security definer set search_path = public as $$
  with me as (
    select public.norm_name(coalesce(auth.jwt() ->> 'email', '')) as e,
           (select public.norm_name(full_name) from public.profiles where id = auth.uid()) as d
  )
  select n.name from public.family_tree n, me
  where (me.e <> '' and exists (select 1 from unnest(n.emails) x where public.norm_name(x) = me.e))
     or (coalesce(array_length(n.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(n.name) = me.d)
  union
  select child.name
  from public.family_tree parent
  join public.family_tree child on child.parent_id = parent.id, me
  where parent.can_edit_children = true
    and ( (me.e <> '' and exists (select 1 from unnest(parent.emails) x where public.norm_name(x) = me.e))
          or (coalesce(array_length(parent.emails, 1), 0) = 0 and me.d <> '' and public.norm_name(parent.name) = me.d) );
$$;
revoke all on function public.my_manageable_names() from public, anon;
grant execute on function public.my_manageable_names() to authenticated;
