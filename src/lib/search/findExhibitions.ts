import { selectExhibitionImages, type ExhibitionImageSource } from "@/lib/exhibitions/selectExhibitionImages";
import { foldedTextMatches } from "@/lib/search/foldHangul";
import { recordMatchesQuery, rpcSearchGroups } from "@/lib/search/matchText";
import { supabase } from "@/lib/supabase/client";

export type SearchNameSlot = {
  username?: string | null;
  display_name?: string | null;
  display_name_ko?: string | null;
  display_name_en?: string | null;
};

export type SearchExhibition = {
  id: string;
  title: string | null;
  title_ko: string | null;
  title_en: string | null;
  hostLabel: string | null;
  curator?: SearchNameSlot | null;
  host?: SearchNameSlot | null;
  host_name?: string | null;
  host_name_ko?: string | null;
  host_name_en?: string | null;
  venue_name?: string | null;
  venue_name_ko?: string | null;
  venue_name_en?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  cover_image_paths?: string[] | null;
  posterPath?: string | null;
};

const SHOW_CAP = 40;

type ShowRow = {
  id?: string;
  title?: string | null;
  title_ko?: string | null;
  title_en?: string | null;
  host_name?: string | null;
  host_name_ko?: string | null;
  host_name_en?: string | null;
  venue_name?: string | null;
  venue_name_ko?: string | null;
  venue_name_en?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  cover_image_paths?: string[] | null;
  host?: SearchNameSlot | SearchNameSlot[] | null;
  curator?: SearchNameSlot | SearchNameSlot[] | null;
};

const SELECT =
  "id, title, title_ko, title_en, host_name, host_name_ko, host_name_en, venue_name, venue_name_ko, venue_name_en, start_date, end_date, cover_image_paths, host:profiles!host_profile_id(username, display_name, display_name_ko, display_name_en), curator:profiles!curator_id(username, display_name, display_name_ko, display_name_en)";

function oneName(value: SearchNameSlot | SearchNameSlot[] | null | undefined): SearchNameSlot | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function labelOf(person: SearchNameSlot | null, fallback: string | null | undefined): string | null {
  const name = person?.display_name_ko || person?.display_name || person?.display_name_en || fallback || null;
  const text = (name ?? "").trim();
  return text || null;
}

function fieldsOf(row: ShowRow): string[] {
  const host = oneName(row.host);
  const curator = oneName(row.curator);
  return [
    row.title ?? "",
    row.title_ko ?? "",
    row.title_en ?? "",
    row.host_name ?? "",
    row.host_name_ko ?? "",
    row.host_name_en ?? "",
    row.venue_name ?? "",
    host?.username ?? "",
    host?.display_name ?? "",
    host?.display_name_ko ?? "",
    host?.display_name_en ?? "",
    curator?.username ?? "",
    curator?.display_name ?? "",
    curator?.display_name_ko ?? "",
    curator?.display_name_en ?? "",
  ];
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text || null;
}

function toHit(row: ShowRow): SearchExhibition | null {
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) return null;
  const host = oneName(row.host);
  const curator = oneName(row.curator);
  const covers = Array.isArray(row.cover_image_paths)
    ? row.cover_image_paths.filter((path): path is string => typeof path === "string" && path.trim().length > 0)
    : null;
  return {
    id,
    title: row.title ?? null,
    title_ko: row.title_ko ?? null,
    title_en: row.title_en ?? null,
    hostLabel: labelOf(host, row.host_name),
    curator,
    host,
    host_name: textOrNull(row.host_name),
    host_name_ko: textOrNull(row.host_name_ko),
    host_name_en: textOrNull(row.host_name_en),
    venue_name: textOrNull(row.venue_name),
    venue_name_ko: textOrNull(row.venue_name_ko),
    venue_name_en: textOrNull(row.venue_name_en),
    start_date: textOrNull(row.start_date),
    end_date: textOrNull(row.end_date),
    cover_image_paths: covers,
    posterPath: null,
  };
}

function rowMatches(query: string, row: ShowRow): boolean {
  const fields = fieldsOf(row);
  if (recordMatchesQuery(query, fields)) return true;
  return foldedTextMatches(query, fields);
}

async function loadShows(ids: string[]): Promise<SearchExhibition[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from("projects").select(SELECT).in("id", ids);
  if (error || !data) return [];
  const byId = new Map<string, SearchExhibition>();
  for (const row of data as ShowRow[]) {
    const hit = toHit(row);
    if (hit) byId.set(hit.id, hit);
  }
  return ids.flatMap((id) => {
    const hit = byId.get(id);
    return hit ? [hit] : [];
  });
}

async function fallbackShows(query: string, limit: number): Promise<SearchExhibition[]> {
  const { data, error } = await supabase
    .from("projects")
    .select(SELECT)
    .eq("project_type", "exhibition")
    .in("status", ["live", "ended"])
    .order("created_at", { ascending: false })
    .limit(80);
  if (error || !data) return [];
  const hits: SearchExhibition[] = [];
  for (const row of data as ShowRow[]) {
    if (!rowMatches(query, row)) continue;
    const hit = toHit(row);
    if (!hit) continue;
    hits.push(hit);
    if (hits.length >= limit) break;
  }
  return hits;
}

async function withPosters(hits: SearchExhibition[]): Promise<SearchExhibition[]> {
  if (hits.length === 0) return hits;
  const ids = hits.map((hit) => hit.id);
  const { data, error } = await supabase
    .from("exhibition_media")
    .select("id, exhibition_id, type, bucket_title, storage_path, sort_order, media_kind, created_at")
    .in("exhibition_id", ids);
  const byId = new Map<string, ExhibitionImageSource[]>();
  if (!error && data) {
    for (const row of data as ExhibitionImageSource[]) {
      const exhibitionId = row.exhibition_id ?? "";
      if (!exhibitionId) continue;
      const list = byId.get(exhibitionId) ?? [];
      list.push(row);
      byId.set(exhibitionId, list);
    }
  }
  return hits.map((hit) => ({
    ...hit,
    posterPath: selectExhibitionImages({
      media: byId.get(hit.id) ?? [],
      coverPaths: hit.cover_image_paths,
    }).representativePath,
  }));
}

function missingRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const message = `${error.code ?? ""} ${error.message ?? ""}`;
  return /PGRST202|schema cache|could not find the function|42883/i.test(message);
}

/**
 * Public exhibitions whose title, host, or curator matches.
 * Same token groups as artworks, so romanization and a light typo
 * travel with the query. Live and ended shows only, unless the
 * database function also returns one the caller hosts.
 */
export async function findExhibitionsForQuery(query: string, limit = SHOW_CAP): Promise<SearchExhibition[]> {
  const queryText = query.trim();
  if (!queryText) return [];
  const groups = rpcSearchGroups(queryText);
  if (groups.length === 0) return [];
  const cap = Math.min(Math.max(limit, 1), SHOW_CAP);
  const { data, error } = await supabase.rpc("search_exhibition_ids", {
    p_groups: groups,
    p_limit: cap,
  });
  if (error) {
    if (!missingRpc(error)) console.warn("[search] search_exhibition_ids failed, using title scan", error);
    return withPosters(await fallbackShows(queryText, cap));
  }
  const ids = (Array.isArray(data) ? data : [])
    .map((row) => {
      if (typeof row === "string") return row;
      if (row && typeof row === "object" && "id" in row) return String((row as { id: unknown }).id ?? "");
      return "";
    })
    .filter((id) => id.length > 0);
  return withPosters(await loadShows(ids.slice(0, cap)));
}

const PARTICIPANT_CAP = 20;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DatedId = { id: string; created_at: string | null };

function datedIds(data: unknown): DatedId[] {
  if (!Array.isArray(data)) return [];
  const rows: DatedId[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const id = "id" in row && typeof row.id === "string" ? row.id : "";
    if (!UUID_RE.test(id)) continue;
    const created = "created_at" in row && typeof row.created_at === "string" ? row.created_at : null;
    rows.push({ id, created_at: created });
  }
  return rows;
}

/**
 * Shows this person is on, using the profile exhibition tab's links:
 * curator or host, claimed external curator, or a public work of theirs
 * in `exhibition_works`. Live and ended only, same as title search.
 */
export async function findParticipantExhibitions(
  profileIds: readonly string[],
  limit = SHOW_CAP,
): Promise<SearchExhibition[]> {
  const ids = profileIds.filter((id, index) => UUID_RE.test(id) && profileIds.indexOf(id) === index).slice(0, PARTICIPANT_CAP);
  if (ids.length === 0) return [];
  const cap = Math.min(Math.max(limit, 1), SHOW_CAP);
  const idList = ids.join(",");
  const [hosted, worked, externals] = await Promise.all([
    supabase
      .from("projects")
      .select("id, created_at")
      .eq("project_type", "exhibition")
      .in("status", ["live", "ended"])
      .or(`curator_id.in.(${idList}),host_profile_id.in.(${idList})`)
      .order("created_at", { ascending: false })
      .limit(cap),
    supabase
      .from("projects")
      .select("id, created_at, exhibition_works!inner(artworks!inner(artist_id))")
      .eq("project_type", "exhibition")
      .in("status", ["live", "ended"])
      .in("exhibition_works.artworks.artist_id", ids)
      .eq("exhibition_works.artworks.visibility", "public")
      .limit(1, { foreignTable: "exhibition_works" })
      .order("created_at", { ascending: false })
      .limit(cap),
    supabase.from("external_artists").select("id").in("claimed_profile_id", ids).limit(40),
  ]);
  const found = [
    ...datedIds(hosted.data),
    ...datedIds(worked.data),
  ];
  const extIds = datedIds(externals.data).map((row) => row.id);
  if (extIds.length > 0) {
    const invited = await supabase
      .from("projects")
      .select("id, created_at")
      .eq("project_type", "exhibition")
      .in("status", ["live", "ended"])
      .in("external_curator_id", extIds)
      .order("created_at", { ascending: false })
      .limit(cap);
    found.push(...datedIds(invited.data));
  }
  found.sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const row of found) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    ordered.push(row.id);
    if (ordered.length >= cap) break;
  }
  return withPosters(await loadShows(ordered));
}
