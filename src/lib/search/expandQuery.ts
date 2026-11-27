import type { SearchBundle } from "@/lib/search/searchBundle";

const MAX_TERMS = 4;
const MAX_TERM = 24;

/** Drop blanks, the original line, and duplicates. Keep the first few words. */
export function cleanExpandedTerms(query: string, raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const whole = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const term = item.trim().replace(/\s+/g, " ").slice(0, MAX_TERM);
    if ([...term].length < 2) continue;
    const key = term.toLowerCase();
    if (key === whole || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

/**
 * Literal-query hits stay in front. Words from the model only append
 * ids that were not already found.
 */
export function mergeSearchBundles(primary: SearchBundle, extras: readonly SearchBundle[]): SearchBundle {
  const artworkIds = [...primary.artworkIds];
  const seenArt = new Set(artworkIds);
  const people = [...primary.people];
  const seenPeople = new Set(people.map((person) => person.id));
  const exhibitions = [...primary.exhibitions];
  const seenShows = new Set(exhibitions.map((show) => show.id));
  for (const extra of extras) {
    for (const id of extra.artworkIds) {
      if (seenArt.has(id)) continue;
      seenArt.add(id);
      artworkIds.push(id);
    }
    for (const person of extra.people) {
      if (seenPeople.has(person.id)) continue;
      seenPeople.add(person.id);
      people.push(person);
    }
    for (const show of extra.exhibitions) {
      if (seenShows.has(show.id)) continue;
      seenShows.add(show.id);
      exhibitions.push(show);
    }
  }
  return {
    intent: primary.intent,
    artworkIds,
    people,
    exhibitions,
    peopleFromNames: primary.peopleFromNames || extras.some((extra) => extra.peopleFromNames),
  };
}
