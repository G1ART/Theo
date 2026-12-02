-- Selection themes.
-- Existing shortlist_items.position stays the order. Nothing is backfilled:
-- theme_id starts null, so a selection with no themes sorts exactly as before.
-- Run this file in the Supabase SQL editor one section at a time.

-- == SECTION 1 == table, column, policies. No function body.

create table if not exists public.shortlist_themes (
  id uuid primary key default gen_random_uuid(),
  shortlist_id uuid not null references public.shortlists (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint shortlist_themes_name_len check (char_length(btrim(name)) between 1 and 80)
);

create index if not exists shortlist_themes_shortlist_position_idx
  on public.shortlist_themes (shortlist_id, position);

alter table public.shortlist_items
  add column if not exists theme_id uuid references public.shortlist_themes (id) on delete set null;

create index if not exists shortlist_items_theme_id_idx
  on public.shortlist_items (theme_id)
  where theme_id is not null;

alter table public.shortlist_themes enable row level security;

drop policy if exists shortlist_themes_owner on public.shortlist_themes;
create policy shortlist_themes_owner
  on public.shortlist_themes
  for all
  to authenticated
  using (public.is_shortlist_owner(shortlist_id))
  with check (public.is_shortlist_owner(shortlist_id));

drop policy if exists shortlist_themes_collab_select on public.shortlist_themes;
create policy shortlist_themes_collab_select
  on public.shortlist_themes
  for select
  to authenticated
  using (public.is_shortlist_collaborator(shortlist_id));

drop policy if exists shortlist_themes_collab_editor on public.shortlist_themes;
create policy shortlist_themes_collab_editor
  on public.shortlist_themes
  for all
  to authenticated
  using (public.is_shortlist_editor(shortlist_id))
  with check (public.is_shortlist_editor(shortlist_id));

drop policy if exists shortlist_themes_account_delegate on public.shortlist_themes;
create policy shortlist_themes_account_delegate
  on public.shortlist_themes
  for all
  to authenticated
  using (public.is_shortlist_owned_by_account_delegate(shortlist_id))
  with check (public.is_shortlist_owned_by_account_delegate(shortlist_id));

grant select, insert, update, delete on public.shortlist_themes to authenticated;
revoke all on public.shortlist_themes from anon;

-- == SECTION 2 == a work's theme must belong to the same selection

create or replace function public.shortlist_item_theme_same_list()
returns trigger
language plpgsql
set search_path = public
as $theme$
declare
  v_list uuid;
begin
  if new.theme_id is null then
    return new;
  end if;
  v_list := (select t.shortlist_id from public.shortlist_themes as t where t.id = new.theme_id);
  if v_list is null or v_list is distinct from new.shortlist_id then
    raise exception 'theme_shortlist_mismatch' using errcode = '23514';
  end if;
  return new;
end;
$theme$;

drop trigger if exists shortlist_item_theme_same_list on public.shortlist_items;
create trigger shortlist_item_theme_same_list
  before insert or update of theme_id, shortlist_id
  on public.shortlist_items
  for each row
  execute function public.shortlist_item_theme_same_list();

revoke all on function public.shortlist_item_theme_same_list() from public;

-- == SECTION 3 == save order and theme membership in one call

create or replace function public.save_shortlist_arrangement(
  p_shortlist_id uuid,
  p_items jsonb,
  p_theme_positions jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $arrange$
declare
  v_uid uuid;
  v_allowed boolean;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  v_allowed := (
    select public.is_shortlist_owner(p_shortlist_id)
        or public.is_shortlist_editor(p_shortlist_id)
        or public.is_shortlist_owned_by_account_delegate(p_shortlist_id)
  );
  if v_allowed is not true then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.shortlist_themes as t
     set position = src.position
    from (
      select
        (elem->>'id')::uuid as id,
        (elem->>'position')::integer as position
      from jsonb_array_elements(coalesce(p_theme_positions, '[]'::jsonb)) as elem
      where (elem->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and (elem->>'position') ~ '^-?[0-9]+$'
    ) as src
   where t.id = src.id
     and t.shortlist_id = p_shortlist_id;

  update public.shortlist_items as i
     set position = src.position,
         theme_id = src.theme_id
    from (
      select
        (elem->>'id')::uuid as id,
        (elem->>'position')::integer as position,
        case
          when coalesce(elem->>'theme_id', '') = '' then null
          else (elem->>'theme_id')::uuid
        end as theme_id
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as elem
      where (elem->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and (elem->>'position') ~ '^-?[0-9]+$'
        and (
          coalesce(elem->>'theme_id', '') = ''
          or (elem->>'theme_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )
    ) as src
   where i.id = src.id
     and i.shortlist_id = p_shortlist_id;
end;
$arrange$;

revoke all on function public.save_shortlist_arrangement(uuid, jsonb, jsonb) from public;
grant execute on function public.save_shortlist_arrangement(uuid, jsonb, jsonb) to authenticated;
