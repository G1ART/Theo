/**
 * A person's name search includes exhibitions they take part in,
 * even when that name is not in the title. Title matches stay,
 * and the same exhibition is listed once.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { mergeExhibitionHits, profileIdsMatchingName } from "../src/lib/search/exhibitionParticipation";

type SearchExhibition = {
  id: string;
  title: string | null;
  title_ko: string | null;
  title_en: string | null;
  hostLabel: string | null;
};

const ROOT = path.resolve(__dirname, "..");

function show(id: string, title: string): SearchExhibition {
  return {
    id,
    title,
    title_ko: title,
    title_en: null,
    hostLabel: null,
  };
}

const artist = "현혜명";
const garden = show("888449ec-37be-4ee0-b84d-6ab1d8673ea5", "빛의 순간을 기억하는 정원");
const titled = show("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Blue Room");

assert.equal(garden.title?.includes(artist), false);
assert.equal(garden.title_ko?.includes(artist), false);

const named = profileIdsMatchingName(artist, [
  {
    id: "8b4dc6e1-d9f7-4ac9-a626-ef61566af657",
    username: "heimyunghyun",
    display_name: artist,
    display_name_ko: artist,
    display_name_en: "Hei Myung Hyun",
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    username: "other",
    display_name: "다른사람",
    match_tier: 4,
    match_similarity: 0.22,
  },
]);
assert.deepEqual(named, ["8b4dc6e1-d9f7-4ac9-a626-ef61566af657"]);

assert.deepEqual(
  profileIdsMatchingName("heimyunghyun", [
    {
      id: "8b4dc6e1-d9f7-4ac9-a626-ef61566af657",
      username: "heimyunghyun",
      display_name: artist,
    },
  ]),
  ["8b4dc6e1-d9f7-4ac9-a626-ef61566af657"],
);

assert.deepEqual(
  profileIdsMatchingName("Hei Myung Hyun", [
    {
      id: "8b4dc6e1-d9f7-4ac9-a626-ef61566af657",
      display_name_en: "Hei Myung Hyun",
      username: "heimyunghyun",
    },
  ]),
  ["8b4dc6e1-d9f7-4ac9-a626-ef61566af657"],
);

assert.deepEqual(
  profileIdsMatchingName("heimyunghyum", [
    {
      id: "8b4dc6e1-d9f7-4ac9-a626-ef61566af657",
      username: "heimyunghyun",
      display_name: artist,
    },
  ]),
  ["8b4dc6e1-d9f7-4ac9-a626-ef61566af657"],
);

assert.deepEqual(
  profileIdsMatchingName("벚꽃", [
    {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      username: "kim",
      display_name: "김작가",
    },
  ]),
  [],
);

const merged = mergeExhibitionHits([titled, garden], [garden, show("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "Other")], 40);
assert.deepEqual(
  merged.map((row) => row.id),
  [titled.id, garden.id, "dddddddd-dddd-4ddd-8ddd-dddddddddddd"],
);

const participationOnly = mergeExhibitionHits([], [garden], 40);
assert.equal(participationOnly.length, 1);
assert.equal(participationOnly[0]?.title, "빛의 순간을 기억하는 정원");
assert.equal(participationOnly[0]?.title?.includes(artist), false);

const shows = readFileSync(path.join(ROOT, "src/lib/search/findExhibitions.ts"), "utf8");
const bundle = readFileSync(path.join(ROOT, "src/lib/search/searchBundle.ts"), "utf8");
assert.match(shows, /search_exhibition_ids/);
assert.match(shows, /exhibition_works!inner/);
assert.match(shows, /artworks!inner\(artist_id\)/);
assert.match(shows, /artist_id/);
assert.match(shows, /curator_id\.in/);
assert.match(shows, /host_profile_id\.in/);
assert.match(shows, /claimed_profile_id/);
assert.match(shows, /external_curator_id/);
assert.match(shows, /\["live", "ended"\]/);
assert.match(bundle, /profileIdsMatchingName\(query, people\)/);
assert.equal(bundle.includes("profileIdsMatchingName(query, related"), false);
assert.match(bundle, /mergeExhibitionHits\(textShows, participantShows\)/);
assert.match(bundle, /findExhibitionsForQuery\(query\)/);

console.log("search-exhibition-participants.test.ts: ok");
