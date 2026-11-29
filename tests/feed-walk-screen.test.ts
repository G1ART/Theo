import assert from "node:assert/strict";
import { feedWalkBootPlan, feedWalkBootScript } from "../src/lib/feed/walk/boot";
import { feedWalkLane, normalizeFeedTab } from "../src/lib/feed/feedTab";
import { splitFirstScreen } from "../src/lib/feed/walk/screen";
import type { FeedModule } from "../src/lib/feed/walk/types";

function work(id: string) {
  return {
    id,
    title: id,
    year: null,
    medium: null,
    artistId: "a",
    artistName: "A",
    artistUsername: null,
    artistAvatarUrl: null,
    imagePath: `${id}.webp`,
    size: null,
    sizeUnit: null,
    curator: null,
    gallery: null,
  };
}

function gallery(key: string, count: number): FeedModule {
  return {
    key,
    type: "artwork_gallery",
    title: { key: "t", params: {} },
    reason: { key: "r", params: {} },
    desktopCount: 3,
    works: Array.from({ length: count }, (_, i) => work(`${key}-${i}`)),
  };
}

function exhibition(key: string): FeedModule {
  return {
    key,
    type: "exhibition_card",
    title: { key: "t", params: {} },
    reason: { key: "r", params: {} },
    exhibition: {
      id: key,
      title: key,
      startDate: null,
      endDate: null,
      curator: null,
      gallery: null,
      coverPath: null,
      city: null,
      works: [],
    },
  };
}

const chapter = splitFirstScreen([
  gallery("works", 4),
  exhibition("show"),
  gallery("curated", 4),
  gallery("more", 4),
]);
assert.deepEqual(
  chapter.visible.map((module) => module.type),
  ["artwork_gallery", "exhibition_card"]
);
assert.equal(chapter.visible[0]?.type === "artwork_gallery" ? chapter.visible[0].works.length : 0, 4);
assert.equal(chapter.later.length, 2);

const long = splitFirstScreen([gallery("only", 24)]);
assert.equal(long.visible.length, 1);
assert.equal(long.visible[0]?.type === "artwork_gallery" ? long.visible[0].works.length : 0, 4);
assert.equal(long.later.length, 1);
assert.equal(long.later[0]?.type === "artwork_gallery" ? long.later[0].works.length : 0, 20);

const cases: { path: string; search: string; signedIn: boolean; lane: string | null }[] = [
  { path: "/", search: "", signedIn: false, lane: "public" },
  { path: "/", search: "", signedIn: true, lane: "personalized" },
  { path: "/feed", search: "?tab=all&sort=latest", signedIn: true, lane: "public" },
  { path: "/feed", search: "?tab=foryou&sort=latest", signedIn: true, lane: "personalized" },
  { path: "/feed", search: "?tab=following&sort=popular", signedIn: true, lane: "following" },
  { path: "/feed", search: "?tab=artworks", signedIn: true, lane: null },
  { path: "/feed", search: "", signedIn: false, lane: "public" },
  { path: "/search", search: "", signedIn: true, lane: null },
];
for (const row of cases) {
  const plan = feedWalkBootPlan(row.path, row.search, row.signedIn);
  assert.equal(plan?.lane ?? null, row.lane, `${row.path} ${row.search} ${row.signedIn}`);
  if (plan && row.path === "/feed") {
    const params = new URLSearchParams(row.search);
    const tab = normalizeFeedTab(params.get("tab"), row.signedIn, true);
    if (tab === "foryou" || tab === "all") {
      assert.equal(plan.lane, feedWalkLane(tab, params.get("tab"), row.signedIn));
    }
  }
}

const script = feedWalkBootScript("ko");
assert.match(script, /theoFeedBootPlan/);
assert.match(script, /sb-/);
assert.match(script, /-auth-token/);
assert.match(script, /\/api\/feed\/walk/);
assert.match(script, /"ko"/);

console.log("feed-walk-screen: ok");
