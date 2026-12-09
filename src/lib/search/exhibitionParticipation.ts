import { recordMatchesQuery } from "@/lib/search/matchText";

/** Same cap as title search in `findExhibitions`. */
export const EXHIBITION_RESULT_CAP = 40;
const NAME_MATCH_CAP = 20;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type NamedSearchProfile = {
  id: string;
  username?: string | null;
  display_name?: string | null;
  display_name_ko?: string | null;
  display_name_en?: string | null;
  /** 0 exact … 3 contains, 4 fuzzy. From `search_people`. */
  match_tier?: number;
  /** pg_trgm score from `search_people`. */
  match_similarity?: number;
};

/**
 * Display name, localized name, or handle. An artwork-theme hit is not
 * a name, so that person's exhibitions stay out of the exhibition section.
 * A light typo stays on the people-search bar: the name text matches, the
 * row is an exact or contains hit, or similarity is at least 0.5.
 */
export function profileIdsMatchingName(query: string, people: readonly NamedSearchProfile[]): string[] {
  const needle = query.trim();
  if (!needle) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const person of people) {
    const id = typeof person.id === "string" ? person.id.trim() : "";
    if (!UUID_RE.test(id) || seen.has(id)) continue;
    const fields = [person.username, person.display_name, person.display_name_ko, person.display_name_en];
    const byName = recordMatchesQuery(needle, fields);
    const tier = person.match_tier;
    const byContains = typeof tier === "number" && tier <= 3;
    const byTypo = typeof person.match_similarity === "number" && person.match_similarity >= 0.5;
    if (!byName && !byContains && !byTypo) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= NAME_MATCH_CAP) break;
  }
  return ids;
}

/** Title hits stay in front. The same exhibition is listed once. */
export function mergeExhibitionHits<T extends { id: string }>(
  primary: readonly T[],
  extra: readonly T[],
  limit = EXHIBITION_RESULT_CAP,
): T[] {
  const cap = Math.min(Math.max(limit, 1), EXHIBITION_RESULT_CAP);
  const out: T[] = [];
  const seen = new Set<string>();
  for (const show of [...primary, ...extra]) {
    if (!show.id || seen.has(show.id)) continue;
    seen.add(show.id);
    out.push(show);
    if (out.length >= cap) break;
  }
  return out;
}
