/**
 * Search results keep the rail pill and list people, then artwork, then exhibitions.
 * Scoring, typo folding, and natural-language matching stay where they were.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { messages } from "../src/lib/i18n/messages";
import { formatPeopleMeta, formatSearchShowDates } from "../src/lib/search/resultRows";

const ROOT = path.resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

assert.equal(messages.en["search.resultsFor"], 'Search results for "{query}"');
assert.equal(messages.ko["search.resultsFor"], '"{query}" 검색 결과');
assert.equal(messages.en["search.people"], "People");
assert.equal(messages.en["search.artworks"], "Artwork");
assert.equal(messages.en["search.exhibitions"], "Exhibition");
assert.equal(messages.ko["search.people"], "사람");
assert.equal(messages.ko["search.artworks"], "작품");
assert.equal(messages.ko["search.exhibitions"], "전시");
assert.equal(messages.en["feed.walk.viewMore"], "View More");
assert.equal(messages.en["rail.myConnection.more"], "more");

assert.equal(
  formatPeopleMeta({ location: "L.A.", medium: "Painting", worksCount: 5, worksLabel: "5 works" }),
  "L.A. Painting, 5 works",
);
assert.equal(
  formatPeopleMeta({ location: null, medium: null, worksCount: 2, worksLabel: "2 works" }),
  "2 works",
);
assert.equal(
  formatPeopleMeta({ location: "Seoul", medium: null, worksCount: 0, worksLabel: "0 works" }),
  "Seoul",
);
assert.equal(
  formatPeopleMeta({ location: "  ", medium: "", worksCount: null, worksLabel: "" }),
  "",
);

assert.equal(formatSearchShowDates("2026-04-25", "2026-06-06"), "2026.04.25 – 2026.06.06");
assert.equal(formatSearchShowDates("2026-04-25T00:00:00Z", null), "2026.04.25");
assert.equal(formatSearchShowDates(null, null), "");
assert.equal(formatSearchShowDates("soon", "later"), "");

const results = read("src/app/search/SearchClient.tsx");
const shell = read("src/components/shell/AppShell.tsx");
const rail = read("src/components/shell/rail/MyConnectionRail.tsx");
const card = read("src/components/search/SearchArtworkCard.tsx");
const intent = read("src/lib/search/searchIntent.ts");
const shows = read("src/lib/search/findExhibitions.ts");

assert.equal(shell.includes("data-search-span"), false);
assert.equal(shell.includes("SearchSpanBar"), false);
assert.match(rail, /data-rail-search/);
assert.equal(rail.includes("data-rail-search-spacer"), false);
assert.match(rail, /rounded-full/);
assert.equal((results.match(/<form/g) ?? []).length, 0);

const body = results.slice(results.indexOf("data-search-heading"));
assert.ok(body.indexOf("peopleBlock()") < body.indexOf("worksBlock()"));
assert.ok(body.indexOf("worksBlock()") < body.indexOf("showsBlock()"));
assert.equal(results.includes("peopleFirst"), false);
assert.equal(results.includes("orderArtworkIds"), false);
assert.equal(results.includes("classifySearchIntent"), false);
assert.match(intent, /export function orderArtworkIds/);
assert.match(intent, /export function classifySearchIntent/);

assert.match(results, /data-search-section="people"/);
assert.match(results, /data-search-section="artworks"/);
assert.match(results, /data-search-section="exhibitions"/);
assert.match(results, /grid-cols-2/);
assert.match(results, /data-search-person/);
assert.match(results, /data-search-person-thumbs/);
assert.match(results, /data-search-poster/);
assert.match(results, /exhibition\.posters/);
assert.match(results, /exhibition\.curator/);
assert.match(results, /shell\.role\.gallery/);
assert.match(results, /feed\.walk\.viewMore/);

const caption = card.slice(card.indexOf("data-search-artwork-caption"));
assert.ok(caption.indexOf("<ArtworkArtistName") < caption.indexOf("{titleLine"));
assert.ok(caption.indexOf("{titleLine") < caption.indexOf("{medium"));
assert.equal(card.includes("ArtworkSizeCapsule"), false);

const fieldsOf = shows.slice(shows.indexOf("function fieldsOf"), shows.indexOf("function textOrNull"));
assert.equal(fieldsOf.includes("start_date"), false);
assert.equal(fieldsOf.includes("cover_image_paths"), false);
assert.match(shows, /search_exhibition_ids/);

console.log("search-results-layout.test.ts: ok");
