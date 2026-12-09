import { hasPublicLinkableUsername } from "@/lib/identity/format";
import { findArtworkIdsForQuery } from "@/lib/search/findArtworkIds";
import { mergeExhibitionHits, profileIdsMatchingName } from "@/lib/search/exhibitionParticipation";
import { findExhibitionsForQuery, findParticipantExhibitions, type SearchExhibition } from "@/lib/search/findExhibitions";
import {
  assembleSearchPeople,
  classifySearchIntent,
  orderArtworkIds,
  type SearchIntent,
} from "@/lib/search/searchIntent";
import { supabase } from "@/lib/supabase/client";
import { searchArtistsByArtwork, searchPeople, type PeopleRec } from "@/lib/supabase/peopleRecs";

export type SearchBundle = {
  intent: SearchIntent;
  artworkIds: string[];
  people: PeopleRec[];
  exhibitions: SearchExhibition[];
  /** True when the people list came from a name search, not only related artists. */
  peopleFromNames: boolean;
};

const ID_CAP = 400;

async function publicArtistIds(ids: string[]): Promise<{ id: string; artistId: string | null }[]> {
  const found = new Map<string, string | null>();
  for (let index = 0; index < ids.length; index += 100) {
    const slice = ids.slice(index, index + 100);
    const { data } = await supabase
      .from("artworks")
      .select("id, artist_id")
      .in("id", slice)
      .eq("visibility", "public");
    for (const row of data ?? []) {
      const id = typeof row.id === "string" ? row.id : "";
      if (!id) continue;
      found.set(id, typeof row.artist_id === "string" ? row.artist_id : null);
    }
  }
  return ids
    .filter((id) => found.has(id))
    .map((id) => ({ id, artistId: found.get(id) ?? null }));
}

/**
 * Full ordered id list, then the caller pages it.
 * Intent is decided here, before any page is cut, so the count and
 * the later pages stay on the same order.
 */
export async function prepareSearch(raw: string): Promise<SearchBundle> {
  const query = raw.trim();
  if (!query) return { intent: "work", artworkIds: [], people: [], exhibitions: [], peopleFromNames: false };

  const [peopleRes, ids, related, textShows] = await Promise.all([
    searchPeople({ q: query, limit: 20 }),
    findArtworkIdsForQuery({ query, mode: "public", limit: ID_CAP }),
    searchArtistsByArtwork({ q: query, limit: 40 }),
    findExhibitionsForQuery(query),
  ]);
  const people = (peopleRes.data ?? []).filter((person) => hasPublicLinkableUsername(person));
  const { intent, personId } = classifySearchIntent(query, people);
  const [rows, participantShows] = await Promise.all([
    publicArtistIds(ids),
    findParticipantExhibitions(profileIdsMatchingName(query, people)),
  ]);
  const artworkIds = orderArtworkIds(rows, intent === "work" ? null : personId);
  const relatedPeople = (related.data ?? []).filter((person) => hasPublicLinkableUsername(person));
  const listed = assembleSearchPeople(query, intent, personId, people, relatedPeople);
  return {
    intent,
    artworkIds,
    people: listed,
    exhibitions: mergeExhibitionHits(textShows, participantShows),
    peopleFromNames: people.length > 0,
  };
}
