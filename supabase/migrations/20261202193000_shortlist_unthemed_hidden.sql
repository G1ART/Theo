-- Remember whether the unthemed header is pinned or dismissed.
-- Works are never removed by that choice. Run one section at a time.
-- The arrangement function keeps its argument list. A marker object inside
-- p_theme_positions carries the flags. Older servers ignore that object.

-- == SECTION 1 == columns and backfill. No function body.

alter table public.shortlists
  add column if not exists unthemed_pinned boolean not null default false;

alter table public.shortlists
  add column if not exists unthemed_hidden boolean not null default false;

update public.shortlists as s
   set unthemed_pinned = true
 where s.unthemed_pinned = false
   and exists (
     select 1
       from public.shortlist_themes as t
      where t.shortlist_id = s.id
   );

-- == SECTION 2 == save function reads the marker. Run this section as one piece.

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
  v_hidden boolean;
  v_pinned boolean;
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

  v_hidden := (
    select case elem->>'unthemed_hidden'
      when 'true' then true
      when 'false' then false
      else null
    end
    from jsonb_array_elements(coalesce(p_theme_positions, '[]'::jsonb)) as elem
    where elem->'unthemed_hidden' is not null
    limit 1
  );
  v_pinned := (
    select case elem->>'unthemed_pinned'
      when 'true' then true
      when 'false' then false
      else null
    end
    from jsonb_array_elements(coalesce(p_theme_positions, '[]'::jsonb)) as elem
    where elem->'unthemed_pinned' is not null
    limit 1
  );
  if v_hidden is not null or v_pinned is not null then
    update public.shortlists as s
       set unthemed_hidden = coalesce(v_hidden, s.unthemed_hidden),
           unthemed_pinned = coalesce(v_pinned, s.unthemed_pinned)
     where s.id = p_shortlist_id;
  end if;
end;
$arrange$;

revoke all on function public.save_shortlist_arrangement(uuid, jsonb, jsonb) from public;
grant execute on function public.save_shortlist_arrangement(uuid, jsonb, jsonb) to authenticated;
