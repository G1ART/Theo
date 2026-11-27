import { foldedTextMatches } from "@/lib/search/foldHangul";
import { recordMatchesQuery, rpcSearchGroups } from "@/lib/search/matchText";
import { supabase } from "@/lib/supabase/client";

export type SearchExhibition = {
  id: string;
  title: string | null;
  title_ko: string | null;
  title_en: string | null;
  hostLabel: string | null;
};

const SHOW_CAP = 40;

type NameSlot = {
  username?: string | null;
  display_name?: string | null;
  display_name_ko?: string | null;
  display_name_en?: string | null;
};

type ShowRow = {
  id?: string;
  title?: string | null;
  title_ko?: string | null;
  title_en?: string | null;
  host_name?: string | null;
  host_name_ko?: string | null;
  host_name_en?: string | null;
  venue_name?: string | null;
  host?: NameSlot | NameSlot[] | null;
  curator?: NameSlot | NameSlot[] | null;
};

const SELECT =
  "id, title, title_ko, title_en, host_name, host_name_ko, host_name_en, venue_name, host:profiles!host_profile_id(username, display_name, display_name_ko, display_name_en), curator:profiles!curator_id(username, display_name, display_name_ko, display_name_en)";

function oneName(value: NameSlot | NameSlot[] | null | undefined): NameSlot | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function labelOf(person: NameSlot | null, fallback: string | null | undefined): string | null {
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

function toHit(row: ShowRow): SearchExhibition | null {
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) return null;
  const host = oneName(row.host);
  return {
    id,
    title: row.title ?? null,
    title_ko: row.title_ko ?? null,
    title_en: row.title_en ?? null,
    hostLabel: labelOf(host, row.host_name),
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
    return fallbackShows(queryText, cap);
  }
  const ids = (Array.isArray(data) ? data : [])
    .map((row) => {
      if (typeof row === "string") return row;
      if (row && typeof row === "object" && "id" in row) return String((row as { id: unknown }).id ?? "");
      return "";
    })
    .filter((id) => id.length > 0);
  return loadShows(ids.slice(0, cap));
}
