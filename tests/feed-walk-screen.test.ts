import assert from "node:assert/strict";
import { feedWalkBootPlan, feedWalkBootScript } from "../src/lib/feed/walk/boot";
import { feedWalkLane, normalizeFeedTab } from "../src/lib/feed/feedTab";
import {
  appendWalkModules,
  nextWalkBatchAction,
  shouldAttachNextWalkBatch,
  startsNewWalkRequest,
  walkCursorAfterAttach,
  walkCursorToRequest,
  walkFollowupCursor,
  walkLoadingCopyVisible,
  walkModuleImageWarm,
  walkNextBatchLeadPx,
  walkSentinelRootMargin,
  WALK_PAGE_RETRY_MS,
} from "../src/lib/feed/walk/paging";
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

const viewport = 800;
const lead = walkNextBatchLeadPx(viewport);
assert.equal(lead, viewport * 2);
assert.equal(walkSentinelRootMargin(viewport), "0px 0px 1600px 0px");
assert.equal(walkSentinelRootMargin(viewport).startsWith("0px 0px"), true);

const opening = {
  scrollY: 0,
  sentinelTop: viewport + 80,
  viewportHeight: viewport,
  hasDeferred: true,
  hasCursor: true,
  busy: false,
};
assert.equal(shouldAttachNextWalkBatch(opening), false);
assert.equal(shouldAttachNextWalkBatch({ ...opening, scrollY: 12 }), true);
assert.equal(shouldAttachNextWalkBatch({ ...opening, sentinelTop: viewport }), true);
assert.equal(shouldAttachNextWalkBatch({ ...opening, sentinelTop: 100 }), true);
assert.equal(
  shouldAttachNextWalkBatch({
    ...opening,
    scrollY: 400,
    sentinelTop: viewport + lead,
    hasDeferred: false,
  }),
  true
);
assert.equal(
  shouldAttachNextWalkBatch({
    ...opening,
    scrollY: 400,
    sentinelTop: viewport + lead + 1,
    hasDeferred: false,
  }),
  false
);
assert.equal(shouldAttachNextWalkBatch({ ...opening, scrollY: 400, busy: true }), false);
assert.equal(
  shouldAttachNextWalkBatch({ ...opening, scrollY: 400, hasDeferred: false, hasCursor: false }),
  false
);

const ready = {
  scrollY: 400,
  sentinelTop: 900,
  viewportHeight: viewport,
  hasDeferred: false,
  cursor: "page-2" as string | null,
  inflightCursor: null as string | null,
  readyCursor: null as string | null,
  busy: false,
  holdingForPaint: false,
  now: 5_000,
  retryAfter: 0,
};
const firstAsk = nextWalkBatchAction(ready);
assert.equal(firstAsk.type, "fetch");
assert.equal(startsNewWalkRequest(firstAsk), true);
const samePage = nextWalkBatchAction({ ...ready, inflightCursor: "page-2" });
assert.equal(samePage.type, "wait");
assert.equal(startsNewWalkRequest(samePage), false);
assert.equal(nextWalkBatchAction({ ...ready, inflightCursor: "page-1" }).type, "wait");
const prepared = nextWalkBatchAction({ ...ready, readyCursor: "page-2" });
assert.equal(prepared.type, "append-ready");
assert.equal(startsNewWalkRequest(prepared), false);
assert.equal(
  walkLoadingCopyVisible({
    feedVisible: true,
    nextRoomReady: true,
    sentinelTop: 900,
    viewportHeight: viewport,
  }),
  false
);
assert.equal(
  nextWalkBatchAction({
    ...ready,
    scrollY: 0,
    sentinelTop: viewport + 80,
    readyCursor: "page-2",
  }).type,
  "wait"
);
const scrolledBack = nextWalkBatchAction({
  ...ready,
  scrollY: 2400,
  sentinelTop: viewport * 6,
  readyCursor: "page-2",
});
assert.equal(scrolledBack.type, "wait");
assert.equal(startsNewWalkRequest(scrolledBack), false);
assert.equal(
  walkLoadingCopyVisible({
    feedVisible: true,
    nextRoomReady: true,
    sentinelTop: viewport * 6,
    viewportHeight: viewport,
  }),
  false
);
assert.equal(
  walkLoadingCopyVisible({
    feedVisible: true,
    nextRoomReady: false,
    sentinelTop: viewport * 6,
    viewportHeight: viewport,
  }),
  false
);
assert.equal(
  walkLoadingCopyVisible({
    feedVisible: true,
    nextRoomReady: false,
    sentinelTop: 40,
    viewportHeight: viewport,
  }),
  false
);
assert.equal(walkCursorToRequest("page-2", null, "page-2"), null);
assert.equal(walkCursorToRequest("page-2", "page-2", null), null);
assert.equal(
  walkFollowupCursor({
    requestedCursor: "page-2",
    nextCursor: "page-3",
    mountCursor: "page-2",
    inflightCursor: null,
    readyCursor: null,
  }),
  "page-3"
);
assert.equal(
  walkFollowupCursor({
    requestedCursor: "page-3",
    nextCursor: "page-4",
    mountCursor: "page-2",
    inflightCursor: null,
    readyCursor: null,
  }),
  null
);
assert.equal(
  walkFollowupCursor({
    requestedCursor: "page-2",
    nextCursor: "page-3",
    mountCursor: "page-2",
    inflightCursor: "page-3",
    readyCursor: null,
  }),
  null
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: null,
    readyCursor: null,
    bufferedNextCursor: null,
  }),
  "page-3"
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: null,
    readyCursor: "page-3",
    bufferedNextCursor: "page-4",
  }),
  "page-4"
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: "page-3",
    readyCursor: null,
    bufferedNextCursor: null,
  }),
  null
);
assert.equal(nextWalkBatchAction({ ...ready, hasDeferred: true }).type, "append-deferred");
assert.equal(nextWalkBatchAction({ ...ready, now: 1_000, retryAfter: 1_000 + WALK_PAGE_RETRY_MS }).type, "wait");
assert.equal(nextWalkBatchAction({ ...ready, now: WALK_PAGE_RETRY_MS, retryAfter: WALK_PAGE_RETRY_MS }).type, "fetch");
assert.equal(nextWalkBatchAction({ ...ready, holdingForPaint: true }).type, "wait");
assert.equal(nextWalkBatchAction({ ...ready, scrollY: 0, sentinelTop: viewport + 50 }).type, "wait");
assert.equal(nextWalkBatchAction({ ...ready, scrollY: 0, sentinelTop: viewport }).type, "fetch");
assert.equal(walkCursorToRequest("page-2", "page-2"), null);
assert.equal(walkCursorToRequest("page-2", null), "page-2");
assert.equal(walkCursorToRequest(null, null), null);

const shown = [gallery("a", 1), gallery("b", 1)];
assert.equal(appendWalkModules(shown, []), shown);
const merged = appendWalkModules(shown, [gallery("b", 1), gallery("c", 1)]);
assert.deepEqual(
  merged.map((module) => module.key),
  ["a", "b", "c"]
);
assert.equal(appendWalkModules(merged, [gallery("c", 1), gallery("b", 1)]), merged);
assert.deepEqual(
  appendWalkModules(merged, [gallery("a", 1)]).map((module) => module.key),
  ["a", "b", "c"]
);

assert.equal(walkModuleImageWarm(0, 2), true);
assert.equal(walkModuleImageWarm(0, 8), false);
assert.equal(walkModuleImageWarm(2, 8), true);
assert.equal(walkModuleImageWarm(7, 8), true);

console.log("feed-walk-screen: ok");
