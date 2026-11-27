import assert from "node:assert/strict";
import { artworkMatchesSearch } from "../src/lib/search/matchText";
import { foldSearchText, foldedTextMatches } from "../src/lib/search/foldHangul";
import { searchCardShowsAsArtist } from "../src/lib/search/credit";
import {
  assembleSearchPeople,
  classifySearchIntent,
  nameCoversQuery,
} from "../src/lib/search/searchIntent";

const DONG = "동同, 심沁, 원源.";

assert.equal(foldSearchText(DONG), "동심원");
assert.equal(foldSearchText("동同, 심沁, 원源. : 오행五行"), "동심원오행");
assert.equal(foldedTextMatches("동심원", [DONG]), true);
assert.equal(foldedTextMatches("오행", ["동同, 심沁, 원源. : 오행五行"]), true);
assert.equal(
  artworkMatchesSearch("동심원", { title: DONG, title_ko: null, title_en: null }),
  true,
);
assert.equal(
  artworkMatchesSearch("동심원", {
    title: "Untitled 遠くの島、近くの腕毛 (Untitled: Island Far Away, Arm Hairs Near)",
  }),
  false,
);
assert.equal(foldSearchText("Untitled 遠くの島、近くの腕毛").includes("동심원"), false);

const gallery = {
  id: "bfba4fc5-d055-4d91-8630-4a686231f9b7",
  username: "g1artkorea",
  display_name: "지원닷아트코리아",
  display_name_ko: "지원닷아트코리아",
  display_name_en: null,
};

assert.equal(gallery.username, "g1artkorea");
assert.equal(nameCoversQuery("지원닷아트", gallery), true);
assert.deepEqual(classifySearchIntent("지원닷아트", [gallery]), {
  intent: "work",
  personId: null,
});

const listed = assembleSearchPeople("지원닷아트", "work", null, [gallery], [
  {
    id: "artist",
    username: "jejeunji",
    display_name: "정은지",
    display_name_ko: "정은지",
    display_name_en: null,
  },
]);
assert.equal(listed[0]?.id, gallery.id);
assert.equal(listed[0]?.username, "g1artkorea");
assert.ok(listed.some((person) => person.id === "artist"));

assert.equal(searchCardShowsAsArtist({ main_role: "gallerist" }, false), false);
assert.equal(searchCardShowsAsArtist({ main_role: "artist" }, false), true);
assert.equal(searchCardShowsAsArtist({ main_role: "gallerist" }, true), true);

console.log("search-fold.test.ts: ok");
