import assert from "node:assert/strict";
import { cleanExpandedTerms, mergeSearchBundles } from "../src/lib/search/expandQuery";
import type { SearchBundle } from "../src/lib/search/searchBundle";

function bundle(partial: Partial<SearchBundle>): SearchBundle {
  return {
    intent: "work",
    artworkIds: [],
    people: [],
    exhibitions: [],
    peopleFromNames: false,
    ...partial,
  };
}

assert.deepEqual(cleanExpandedTerms("파란 달", ["파랑", "달", "파란 달", "달", ""]), ["파랑"]);
assert.deepEqual(cleanExpandedTerms("지원닷아트", []), []);
assert.deepEqual(cleanExpandedTerms("지원닷아트", "nope"), []);

const primary = bundle({
  intent: "person",
  artworkIds: ["exact"],
  people: [{ id: "gallery", username: "g1artkorea", display_name: "지원닷아트코리아" } as SearchBundle["people"][number]],
  exhibitions: [{ id: "show", title: "동同, 심沁, 원源.", title_ko: null, title_en: null, hostLabel: "지원닷아트코리아" }],
  peopleFromNames: true,
});
const extra = bundle({
  artworkIds: ["exact", "blue"],
  people: [{ id: "other", username: "someone", display_name: "Someone" } as SearchBundle["people"][number]],
  exhibitions: [{ id: "show", title: "x", title_ko: null, title_en: null, hostLabel: null }],
});
const merged = mergeSearchBundles(primary, [extra]);
assert.deepEqual(merged.artworkIds, ["exact", "blue"]);
assert.deepEqual(
  merged.people.map((person) => person.id),
  ["gallery", "other"],
);
assert.deepEqual(
  merged.exhibitions.map((show) => show.id),
  ["show"],
);
assert.equal(merged.intent, "person");

console.log("search-expand.test.ts: ok");
