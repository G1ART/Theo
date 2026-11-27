-- 2026-11-27 — Fold same-reading hanja into search, and search exhibitions
-- with the same trigram rule as works.
-- Live and ended exhibitions only, plus a show the caller hosts.
-- Public artwork search still requires visibility = public, so someone
-- else's draft stays out. No price or availability column is read.
-- Dollar tags are letters only. Apply section by section if the editor splits on semicolons.

-- == SECTION 1 == hanja reading for a gloss character
create or replace function public.search_hanja_reading(p_ch text)
returns text
language sql
immutable
set search_path = public
as $hanja$
  select case p_ch
    when '同' then '동'
    when '沁' then '심'
    when '源' then '원'
    when '五' then '오'
    when '行' then '행'
    else null
  end;
$hanja$;

grant execute on function public.search_hanja_reading(text) to anon, authenticated;

-- == SECTION 2 == fold hangul and the hanja that repeat it
create or replace function public.search_fold_text(p_text text)
returns text
language plpgsql
immutable
set search_path = public
as $fold$
declare
  v_text text := coalesce(p_text, '');
  v_len int := char_length(v_text);
  v_i int := 1;
  v_out text := '';
  v_ch text;
  v_run text;
  v_readings text;
  v_reading text;
  v_k int;
begin
  while v_i <= v_len loop
    v_ch := substr(v_text, v_i, 1);
    if v_ch ~ '[가-힣]' then
      v_run := '';
      while v_i <= v_len and substr(v_text, v_i, 1) ~ '[가-힣]' loop
        v_run := v_run || substr(v_text, v_i, 1);
        v_i := v_i + 1;
      end loop;
      v_out := v_out || v_run;
      v_k := v_i;
      v_readings := '';
      while v_k <= v_len loop
        v_reading := public.search_hanja_reading(substr(v_text, v_k, 1));
        exit when v_reading is null;
        v_readings := v_readings || v_reading;
        v_k := v_k + 1;
      end loop;
      if v_readings <> '' and v_readings = v_run then
        v_i := v_k;
      end if;
    elsif v_ch ~ '[0-9A-Za-z]' then
      v_out := v_out || lower(v_ch);
      v_i := v_i + 1;
    else
      v_i := v_i + 1;
    end if;
  end loop;
  return v_out;
end;
$fold$;

grant execute on function public.search_fold_text(text) to anon, authenticated;

-- == SECTION 3 == search_artwork_ids — folded titles, host and curator names
create or replace function public.search_artwork_ids(
  p_groups jsonb,
  p_mode text default 'public',
  p_owner uuid default null,
  p_limit int default 30
)
returns table(id uuid)
language sql
stable
security invoker
set search_path = public
as $search$
  with params as (
    select
      least(greatest(coalesce(p_limit, 30), 1), 400) as lim,
      coalesce(p_owner, auth.uid()) as owner_id,
      lower(coalesce(nullif(btrim(p_mode), ''), 'public')) as mode,
      case
        when jsonb_typeof(p_groups) = 'array' then least(jsonb_array_length(p_groups), 4)
        else 0
      end as groups
  ),
  alts as (
    select g.i as grp, t.ord, lower(left(btrim(t.alt), 80)) as alt
    from params pr
    cross join generate_series(0, pr.groups - 1) as g(i)
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(p_groups -> g.i) = 'array' then p_groups -> g.i else '[]'::jsonb end
    ) with ordinality as t(alt, ord)
    where btrim(t.alt) <> ''
  ),
  scoped as (
    select
      a.id,
      a.created_at,
      lower(concat_ws(
        ' ',
        a.title, a.title_ko, a.title_en,
        a.medium, a.medium_ko, a.medium_en,
        left(coalesce(a.story, ''), 500),
        left(coalesce(a.story_ko, ''), 500),
        left(coalesce(a.story_en, ''), 500),
        public.search_fold_text(concat_ws(' ', a.title, a.title_ko, a.title_en)),
        artist.username, artist.display_name, artist.display_name_ko, artist.display_name_en,
        uploader.username, uploader.display_name, uploader.display_name_ko, uploader.display_name_en,
        ex.titles,
        ex.folded
      )) as blob,
      coalesce(a.title, '') as title,
      coalesce(a.title_ko, '') as title_ko,
      coalesce(a.title_en, '') as title_en,
      public.search_fold_text(concat_ws(' ', a.title, a.title_ko, a.title_en)) as title_folded,
      coalesce(artist.username, '') as artist_username,
      coalesce(artist.display_name, '') as artist_name,
      coalesce(artist.display_name_ko, '') as artist_ko,
      coalesce(artist.display_name_en, '') as artist_en,
      coalesce(uploader.username, '') as uploader_username,
      coalesce(uploader.display_name, '') as uploader_name,
      coalesce(uploader.display_name_ko, '') as uploader_ko,
      coalesce(uploader.display_name_en, '') as uploader_en,
      coalesce(ex.titles, '') as exhibitions,
      coalesce(ex.folded, '') as exhibitions_folded
    from public.artworks a
    cross join params pr
    left join public.profiles artist on artist.id = a.artist_id
    left join public.profiles uploader on uploader.id = a.created_by
    left join lateral (
      select
        string_agg(concat_ws(' ',
          proj.title, proj.title_ko, proj.title_en,
          public.search_fold_text(concat_ws(' ', proj.title, proj.title_ko, proj.title_en)),
          hostp.username, hostp.display_name, hostp.display_name_ko, hostp.display_name_en,
          curp.username, curp.display_name, curp.display_name_ko, curp.display_name_en,
          proj.host_name, proj.host_name_ko, proj.host_name_en
        ), ' ') as titles,
        string_agg(
          public.search_fold_text(concat_ws(' ', proj.title, proj.title_ko, proj.title_en)),
          ' '
        ) as folded
      from public.exhibition_works ew
      join public.projects proj on proj.id = ew.exhibition_id
      left join public.profiles hostp on hostp.id = proj.host_profile_id
      left join public.profiles curp on curp.id = proj.curator_id
      where ew.work_id = a.id
        and (
          proj.status in ('live', 'ended')
          or proj.curator_id = auth.uid()
          or proj.host_profile_id = auth.uid()
        )
    ) ex on true
    where pr.groups >= 1
      and (
        (pr.mode = 'public' and a.visibility = 'public')
        or (
          pr.mode = 'attachable'
          and (
            a.visibility = 'public'
            or (pr.owner_id is not null and a.artist_id = pr.owner_id)
            or (pr.owner_id is not null and a.created_by = pr.owner_id)
          )
        )
        or (
          pr.mode = 'library'
          and pr.owner_id is not null
          and (
            a.artist_id = pr.owner_id
            or a.created_by = pr.owner_id
            or exists (
              select 1
              from public.claims c
              where c.work_id = a.id
                and c.subject_profile_id = pr.owner_id
                and (c.status is null or c.status = 'confirmed')
            )
          )
        )
      )
  ),
  best as (
    select
      s.id,
      s.created_at,
      x.grp,
      max(
        case
          when strpos(s.blob, x.alt) > 0
            or (
              char_length(public.search_fold_text(x.alt)) >= 2
              and strpos(s.blob, public.search_fold_text(x.alt)) > 0
            )
            then case when x.ord = 1 then 3 else 2 end
          when x.ord > 1 then 0
          when char_length(x.alt) >= 4 and x.alt ~ '[a-z가-힣]' then greatest(
            word_similarity(x.alt, s.title),
            word_similarity(x.alt, s.title_ko),
            word_similarity(x.alt, s.title_en),
            word_similarity(x.alt, s.title_folded),
            word_similarity(x.alt, s.artist_username),
            word_similarity(x.alt, s.artist_name),
            word_similarity(x.alt, s.artist_ko),
            word_similarity(x.alt, s.artist_en),
            word_similarity(x.alt, s.uploader_username),
            word_similarity(x.alt, s.uploader_name),
            word_similarity(x.alt, s.uploader_ko),
            word_similarity(x.alt, s.uploader_en),
            word_similarity(x.alt, s.exhibitions),
            word_similarity(x.alt, s.exhibitions_folded)
          )
          when x.alt ~ '[가-힣]' and char_length(x.alt) between 2 and 3 then greatest(
            word_similarity(x.alt, s.artist_name),
            word_similarity(x.alt, s.artist_ko),
            word_similarity(x.alt, s.title),
            word_similarity(x.alt, s.title_ko),
            word_similarity(x.alt, s.title_folded),
            word_similarity(x.alt, s.exhibitions_folded)
          )
          else 0
        end
      ) as score
    from scoped s
    cross join alts x
    group by s.id, s.created_at, x.grp
  )
  select b.id
  from best b
  cross join params pr
  group by b.id, b.created_at, pr.groups
  having count(*) filter (where b.score >= 0.5) = pr.groups
  order by min(b.score) desc, b.created_at desc nulls last, b.id desc
  limit (select lim from params);
$search$;

grant execute on function public.search_artwork_ids(jsonb, text, uuid, int)
  to anon, authenticated;

-- == SECTION 4 == search_exhibition_ids — title, host, curator
create or replace function public.search_exhibition_ids(
  p_groups jsonb,
  p_limit int default 30
)
returns table(id uuid)
language sql
stable
security invoker
set search_path = public
as $shows$
  with params as (
    select
      least(greatest(coalesce(p_limit, 30), 1), 80) as lim,
      case
        when jsonb_typeof(p_groups) = 'array' then least(jsonb_array_length(p_groups), 4)
        else 0
      end as groups
  ),
  alts as (
    select g.i as grp, t.ord, lower(left(btrim(t.alt), 80)) as alt
    from params pr
    cross join generate_series(0, pr.groups - 1) as g(i)
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(p_groups -> g.i) = 'array' then p_groups -> g.i else '[]'::jsonb end
    ) with ordinality as t(alt, ord)
    where btrim(t.alt) <> ''
  ),
  scoped as (
    select
      proj.id,
      proj.created_at,
      lower(concat_ws(
        ' ',
        proj.title, proj.title_ko, proj.title_en,
        public.search_fold_text(concat_ws(' ', proj.title, proj.title_ko, proj.title_en)),
        proj.host_name, proj.host_name_ko, proj.host_name_en,
        proj.venue_name, proj.venue_name_ko, proj.venue_name_en,
        hostp.username, hostp.display_name, hostp.display_name_ko, hostp.display_name_en,
        curp.username, curp.display_name, curp.display_name_ko, curp.display_name_en
      )) as blob,
      coalesce(proj.title, '') as title,
      coalesce(proj.title_ko, '') as title_ko,
      coalesce(proj.title_en, '') as title_en,
      public.search_fold_text(concat_ws(' ', proj.title, proj.title_ko, proj.title_en)) as title_folded,
      coalesce(hostp.display_name, '') as host_name,
      coalesce(hostp.display_name_ko, '') as host_ko,
      coalesce(hostp.username, '') as host_user,
      coalesce(curp.display_name, '') as curator_name,
      coalesce(curp.display_name_ko, '') as curator_ko,
      coalesce(curp.username, '') as curator_user
    from public.projects proj
    cross join params pr
    left join public.profiles hostp on hostp.id = proj.host_profile_id
    left join public.profiles curp on curp.id = proj.curator_id
    where pr.groups >= 1
      and proj.project_type = 'exhibition'
      and (
        proj.status in ('live', 'ended')
        or proj.curator_id = auth.uid()
        or proj.host_profile_id = auth.uid()
      )
  ),
  best as (
    select
      s.id,
      s.created_at,
      x.grp,
      max(
        case
          when strpos(s.blob, x.alt) > 0
            or (
              char_length(public.search_fold_text(x.alt)) >= 2
              and strpos(s.blob, public.search_fold_text(x.alt)) > 0
            )
            then case when x.ord = 1 then 3 else 2 end
          when x.ord > 1 then 0
          when char_length(x.alt) >= 4 and x.alt ~ '[a-z가-힣]' then greatest(
            word_similarity(x.alt, s.title),
            word_similarity(x.alt, s.title_ko),
            word_similarity(x.alt, s.title_en),
            word_similarity(x.alt, s.title_folded),
            word_similarity(x.alt, s.host_name),
            word_similarity(x.alt, s.host_ko),
            word_similarity(x.alt, s.host_user),
            word_similarity(x.alt, s.curator_name),
            word_similarity(x.alt, s.curator_ko),
            word_similarity(x.alt, s.curator_user)
          )
          when x.alt ~ '[가-힣]' and char_length(x.alt) between 2 and 3 then greatest(
            word_similarity(x.alt, s.title),
            word_similarity(x.alt, s.title_ko),
            word_similarity(x.alt, s.title_folded),
            word_similarity(x.alt, s.host_name),
            word_similarity(x.alt, s.host_ko),
            word_similarity(x.alt, s.curator_name),
            word_similarity(x.alt, s.curator_ko)
          )
          else 0
        end
      ) as score
    from scoped s
    cross join alts x
    group by s.id, s.created_at, x.grp
  )
  select b.id
  from best b
  cross join params pr
  group by b.id, b.created_at, pr.groups
  having count(*) filter (where b.score >= 0.5) = pr.groups
  order by min(b.score) desc, b.created_at desc nulls last, b.id desc
  limit (select lim from params);
$shows$;

grant execute on function public.search_exhibition_ids(jsonb, int)
  to anon, authenticated;
