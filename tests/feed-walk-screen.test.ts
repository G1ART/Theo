import assert from "node:assert/strict";
import { feedWalkBootPlan, feedWalkBootScript } from "../src/lib/feed/walk/boot";
import { feedWalkLane, normalizeFeedTab } from "../src/lib/feed/feedTab";
import {
  appendWalkModules,
  modulesMountedFromPage,
  nextWalkBatchAction,
  desktopModuleBufferShort,
  pageAttachOffscreen,
  pagesStillBelowFold,
  shouldPrefetchWalkPage,
  startsNewWalkRequest,
  walkBelowTargetPx,
  walkCursorAfterAttach,
  walkCursorToRequest,
  walkFollowupCursor,
  walkDesktopSurface,
  walkDesktopUserAgent,
  walkIsDesktop,
  walkLoadingCopyVisible,
  walkModuleImageWarm,
  walkNextBatchLeadPx,
  walkPagesAhead,
  walkSentinelRootMargin,
  WALK_DESKTOP_BELOW_MODULES,
  WALK_DESKTOP_INITIAL_MODULES,
  WALK_DESKTOP_MIN_PX,
  WALK_DESKTOP_PREFETCH_PAGES,
  WALK_MAX_INFLIGHT,
  WALK_PAGE_RETRY_MS,
  WALK_PREFETCH_PAGES,
} from "../src/lib/feed/walk/paging";
import { modulesForFirstPaint, openingContinuation, splitFirstScreen } from "../src/lib/feed/walk/screen";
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

const six = splitFirstScreen([
  gallery("works", 4),
  exhibition("show"),
  gallery("curated", 4),
  gallery("artist", 4),
  gallery("more", 4),
  gallery("tail", 4),
]);
assert.equal(six.visible.length, 2);
assert.deepEqual(
  six.visible.map((module) => module.key),
  ["works", "show"]
);
assert.equal(six.later.length, 4);
assert.equal(openingContinuation(six.later).length, six.later.length);
assert.deepEqual(
  openingContinuation(six.later).map((module) => module.key),
  ["curated", "artist", "more", "tail"]
);
const joined = appendWalkModules(six.visible, openingContinuation(six.later));
assert.equal(joined.length, 6);
assert.equal(joined.length - six.visible.length, six.later.length);
assert.notEqual(joined.length - six.visible.length, 2);
assert.deepEqual(
  joined.map((module) => module.key),
  ["works", "show", "curated", "artist", "more", "tail"]
);

const long = splitFirstScreen([gallery("only", 24)]);
assert.equal(long.visible.length, 1);
assert.equal(long.visible[0]?.type === "artwork_gallery" ? long.visible[0].works.length : 0, 4);
assert.equal(long.later.length, 1);
assert.equal(long.later[0]?.type === "artwork_gallery" ? long.later[0].works.length : 0, 20);
const longJoined = appendWalkModules(long.visible, openingContinuation(long.later));
assert.equal(longJoined.length, 2);
assert.equal(longJoined[1]?.type === "artwork_gallery" ? longJoined[1].works.length : 0, 20);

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
assert.match(script, /theoWalkDesktop/);
assert.match(script, /min-width: 1024px/);
assert.match(script, /desktop:desktop/);
assert.match(script, /sb-/);
assert.match(script, /-auth-token/);
assert.match(script, /\/api\/feed\/walk/);
assert.match(script, /"ko"/);
assert.equal(walkDesktopSurface({ width: 1440, userAgent: "Mobile" }), true);
assert.equal(walkDesktopSurface({ width: 390, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile" }), false);
assert.equal(
  walkDesktopSurface({
    width: 390,
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
  }),
  true
);
assert.equal(walkDesktopSurface({ width: 390, userAgent: "Mobile", query: "1" }), true);
assert.equal(walkDesktopSurface({ desktop: true, width: 390, userAgent: "" }), true);
assert.equal(walkDesktopUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel) Mobile"), false);
assert.equal(walkDesktopUserAgent(null), false);

const viewport = 800;
const lead = walkNextBatchLeadPx(viewport);
assert.equal(lead, viewport * 2);
assert.equal(walkSentinelRootMargin(viewport), "0px 0px 1600px 0px");
assert.equal(walkSentinelRootMargin(viewport).startsWith("0px 0px"), true);

assert.equal(WALK_PREFETCH_PAGES, 2);
assert.equal(shouldPrefetchWalkPage(0), true);
assert.equal(shouldPrefetchWalkPage(1), true);
assert.equal(shouldPrefetchWalkPage(2), false);
assert.equal(walkPagesAhead(1, 1, 0), 2);
const aheadLine = viewport + lead;
assert.equal(pagesStillBelowFold({ markerTops: [900, 2000], viewportHeight: viewport }), 0);
assert.equal(pagesStillBelowFold({ markerTops: [aheadLine], viewportHeight: viewport }), 0);
assert.equal(pagesStillBelowFold({ markerTops: [aheadLine + 1, 5000], viewportHeight: viewport }), 2);
assert.equal(pagesStillBelowFold({ markerTops: [1000, aheadLine + 1], viewportHeight: viewport }), 1);
assert.equal(pagesStillBelowFold({ markerTops: [-20, 400], viewportHeight: viewport }), 0);
assert.equal(pagesStillBelowFold({ markerTops: [null, 100], viewportHeight: viewport }), 1);

const ready = {
  hasDeferred: false,
  cursor: "page-2" as string | null,
  inflightCursor: null as string | null,
  readyCursor: null as string | null,
  busy: false,
  holdingForPaint: false,
  now: 5_000,
  retryAfter: 0,
  pagesAhead: 0,
};
const firstAsk = nextWalkBatchAction(ready);
assert.equal(firstAsk.type, "fetch");
assert.equal(firstAsk.type === "fetch" ? firstAsk.cursor : "", "page-2");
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
// Received pages join before the fold reaches them. Two pages already
// ahead do not open a third, and scrolling back does not ask again.
assert.equal(nextWalkBatchAction({ ...ready, readyCursor: "page-2", pagesAhead: 2 }).type, "append-ready");
assert.equal(nextWalkBatchAction({ ...ready, pagesAhead: 2 }).type, "wait");
assert.equal(startsNewWalkRequest(nextWalkBatchAction({ ...ready, pagesAhead: 2 })), false);
assert.equal(nextWalkBatchAction({ ...ready, pagesAhead: 1 }).type, "fetch");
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
    pagesAhead: 1,
  }),
  "page-3"
);
assert.equal(
  walkFollowupCursor({
    requestedCursor: "page-2",
    nextCursor: "page-3",
    mountCursor: "page-2",
    inflightCursor: null,
    readyCursor: null,
    pagesAhead: 2,
  }),
  null
);
assert.equal(
  walkFollowupCursor({
    requestedCursor: "page-3",
    nextCursor: "page-4",
    mountCursor: "page-2",
    inflightCursor: null,
    readyCursor: null,
    pagesAhead: 0,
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
    pagesAhead: 1,
  }),
  null
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: null,
    readyCursor: null,
    bufferedNextCursor: null,
    pagesAhead: 1,
  }),
  "page-3"
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: null,
    readyCursor: "page-3",
    bufferedNextCursor: "page-4",
    pagesAhead: 1,
  }),
  "page-4"
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: null,
    readyCursor: "page-3",
    bufferedNextCursor: "page-4",
    pagesAhead: 2,
  }),
  null
);
assert.equal(
  walkCursorAfterAttach({
    nextCursor: "page-3",
    inflightCursor: "page-3",
    readyCursor: null,
    bufferedNextCursor: null,
    pagesAhead: 1,
  }),
  null
);
assert.equal(nextWalkBatchAction({ ...ready, hasDeferred: true }).type, "append-deferred");
assert.equal(nextWalkBatchAction({ ...ready, hasDeferred: true, pagesAhead: 2 }).type, "append-deferred");
assert.equal(nextWalkBatchAction({ ...ready, now: 1_000, retryAfter: 1_000 + WALK_PAGE_RETRY_MS }).type, "wait");
assert.equal(
  nextWalkBatchAction({
    ...ready,
    hasDeferred: true,
    now: 1_000,
    retryAfter: 1_000 + WALK_PAGE_RETRY_MS,
  }).type,
  "append-deferred"
);
assert.equal(nextWalkBatchAction({ ...ready, now: WALK_PAGE_RETRY_MS, retryAfter: WALK_PAGE_RETRY_MS }).type, "fetch");
assert.equal(nextWalkBatchAction({ ...ready, holdingForPaint: true }).type, "wait");
assert.equal(nextWalkBatchAction({ ...ready, hasDeferred: true, holdingForPaint: true }).type, "wait");
assert.equal(walkCursorToRequest("page-2", "page-2"), null);
assert.equal(walkCursorToRequest("page-2", null), "page-2");
assert.equal(walkCursorToRequest(null, null), null);

// One drain joins every module already in hand, then keeps two server
// pages ahead. It never stops after two blocks, and it does not open a third page.
{
  const pages = {
    p1: ["p1a", "p1b", "p1c", "p1d", "p1e", "p1f"],
    p2: ["p2a", "p2b", "p2c", "p2d"],
    p3: ["p3a", "p3b"],
  } as const;
  const nextOf = (cursor: string | null) => (cursor === "p1" ? "p2" : cursor === "p2" ? "p3" : null);
  let mounted = six.visible.map((module) => module.key);
  let later = openingContinuation(six.later).map((module) => module.key);
  let below = 0;
  const buffered = new Set<string>();
  let inflight: string | null = null;
  let cursor: string | null = "p1";
  const fetched: string[] = [];
  const readyCount = () => {
    if (!cursor || !buffered.has(cursor)) return 0;
    const follow = nextOf(cursor);
    return follow && buffered.has(follow) ? 2 : 1;
  };
  const drain = () => {
    const before = mounted.length;
    for (let step = 0; step < 8; step += 1) {
      const action = nextWalkBatchAction({
        hasDeferred: later.length > 0,
        cursor,
        inflightCursor: inflight,
        readyCursor: cursor && buffered.has(cursor) ? cursor : null,
        busy: false,
        holdingForPaint: false,
        now: 5_000,
        retryAfter: 0,
        pagesAhead: walkPagesAhead(below, readyCount(), inflight ? 1 : 0),
      });
      if (action.type === "wait" || action.type === "fetch") {
        if (action.type === "fetch" && !fetched.includes(action.cursor) && inflight !== action.cursor) {
          fetched.push(action.cursor);
          inflight = action.cursor;
        }
        break;
      }
      if (action.type === "append-deferred") {
        mounted = [...mounted, ...later];
        later = [];
        continue;
      }
      const page = pages[cursor as "p1" | "p2"];
      if (!page) break;
      mounted = [...mounted, ...page];
      below += 1;
      buffered.delete(cursor!);
      cursor = nextOf(cursor);
    }
    const added = mounted.length - before;
    assert.notEqual(added, 2);
    return added;
  };
  assert.equal(
    nextWalkBatchAction({
      hasDeferred: true,
      cursor,
      inflightCursor: null,
      readyCursor: null,
      busy: false,
      holdingForPaint: true,
      now: 5_000,
      retryAfter: 0,
      pagesAhead: 0,
    }).type,
    "wait"
  );
  assert.equal(drain(), six.later.length);
  assert.deepEqual(mounted, ["works", "show", "curated", "artist", "more", "tail"]);
  assert.deepEqual(fetched, ["p1"]);
  buffered.add("p1");
  inflight = null;
  drain();
  assert.equal(below, 1);
  assert.deepEqual(fetched, ["p1", "p2"]);
  assert.equal(mounted.filter((key) => key.startsWith("p1")).length, 6);
  buffered.add("p2");
  inflight = null;
  drain();
  assert.equal(below, 2);
  assert.deepEqual(fetched, ["p1", "p2"]);
  assert.equal(fetched.includes("p3"), false);
  assert.equal(mounted.filter((key) => key.startsWith("p2")).length, 4);
  const stayed = mounted.slice();
  below = 2;
  drain();
  assert.deepEqual(mounted, stayed);
  assert.deepEqual(fetched, ["p1", "p2"]);
  below = 1;
  drain();
  assert.deepEqual(fetched, ["p1", "p2", "p3"]);
  assert.equal(fetched.filter((cursor) => cursor === "p1").length, 1);
  assert.equal(fetched.filter((cursor) => cursor === "p2").length, 1);
}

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

// Desktop still asks while fewer than twelve module cards are below the
// viewport. The page that arrives is mounted whole. A phone still stops
// at two. Desktop does not reveal that page three modules at a time.
assert.equal(walkIsDesktop(WALK_DESKTOP_MIN_PX), true);
assert.equal(walkIsDesktop(WALK_DESKTOP_MIN_PX - 1), false);
assert.equal(WALK_DESKTOP_BELOW_MODULES, 12);
assert.equal(WALK_DESKTOP_INITIAL_MODULES, WALK_DESKTOP_BELOW_MODULES + 2);
assert.equal(desktopModuleBufferShort(11), true);
assert.equal(desktopModuleBufferShort(12), false);
assert.equal(desktopModuleBufferShort(null), true);
assert.equal(WALK_DESKTOP_PREFETCH_PAGES, 3);
assert.equal(WALK_MAX_INFLIGHT, 3);
assert.equal(walkBelowTargetPx(viewport, 1280), viewport * 3);
assert.equal(walkBelowTargetPx(viewport, 390), viewport * 2);
assert.equal(walkSentinelRootMargin(viewport, 1280), "0px 0px 2400px 0px");
assert.equal(pageAttachOffscreen(viewport * 2, viewport), true);
assert.equal(pageAttachOffscreen(viewport * 2 - 1, viewport), false);
assert.equal(shouldPrefetchWalkPage(2, 1280), true);
assert.equal(shouldPrefetchWalkPage(3, 1280), false);
assert.equal(shouldPrefetchWalkPage(2, 390), false);
assert.equal(walkModuleImageWarm(0, 30, 1280), true);
assert.equal(walkModuleImageWarm(12, 30, 1280), true);
assert.equal(walkModuleImageWarm(0, 30, 390), false);
assert.equal(walkModuleImageWarm(24, 30, 390), true);

const desktop = {
  hasDeferred: false,
  cursor: "page-2" as string | null,
  inflightCursor: null as string | null,
  readyCursor: null as string | null,
  busy: false,
  holdingForPaint: false,
  now: 5_000,
  retryAfter: 0,
  pagesAhead: 0,
  width: 1280,
  viewportHeight: viewport,
  remainingBelowPx: viewport * 3 - 1,
  fetchCursor: "page-2" as string | null,
  inflightCount: 0,
  modulesBelow: 11,
};
assert.equal(nextWalkBatchAction(desktop).type, "fetch");
assert.equal(nextWalkBatchAction({ ...desktop, readyCursor: "page-2", pagesAhead: 1, modulesBelow: 12 }).type, "append-ready");
assert.equal(
  nextWalkBatchAction({
    ...desktop,
    remainingBelowPx: viewport * 8,
    pagesAhead: WALK_DESKTOP_PREFETCH_PAGES,
    fetchCursor: "page-4",
    modulesBelow: 11,
  }).type,
  "fetch"
);
assert.equal(
  nextWalkBatchAction({
    ...desktop,
    remainingBelowPx: viewport * 8,
    pagesAhead: WALK_DESKTOP_PREFETCH_PAGES,
    fetchCursor: "page-5",
    modulesBelow: WALK_DESKTOP_BELOW_MODULES,
  }).type,
  "wait"
);
assert.equal(
  startsNewWalkRequest(
    nextWalkBatchAction({
      ...desktop,
      pagesAhead: 3,
      remainingBelowPx: viewport * 8,
      fetchCursor: "page-5",
      modulesBelow: WALK_DESKTOP_BELOW_MODULES,
    })
  ),
  false
);
// Eleven cards below still asks, even when three pages and a tall pixel gap are already counted.
assert.equal(
  nextWalkBatchAction({
    ...desktop,
    remainingBelowPx: viewport * 8,
    pagesAhead: 3,
    fetchCursor: "page-5",
    modulesBelow: WALK_DESKTOP_BELOW_MODULES - 1,
  }).type,
  "fetch"
);
assert.equal(nextWalkBatchAction({ ...desktop, inflightCursor: "page-2", inflightCount: 1 }).type, "wait");
assert.equal(nextWalkBatchAction({ ...desktop, inflightCount: WALK_MAX_INFLIGHT, fetchCursor: "page-9" }).type, "wait");
assert.equal(nextWalkBatchAction({ ...desktop, fetchCursor: null }).type, "wait");
assert.equal(
  nextWalkBatchAction({ ...desktop, hasDeferred: true, pagesAhead: 3, remainingBelowPx: viewport * 5, modulesBelow: 20 }).type,
  "append-deferred"
);
// The phone cap is unchanged at the width just under the desktop breakpoint.
assert.equal(nextWalkBatchAction({ ...ready, width: WALK_DESKTOP_MIN_PX - 1, pagesAhead: 2, modulesBelow: 0 }).type, "wait");

const desktopOpen = modulesForFirstPaint(
  Array.from({ length: 21 }, (_, index) => gallery(`open-${index}`, 3)),
  true
);
assert.equal(desktopOpen.visible.length, 21);
assert.deepEqual(desktopOpen.later, []);
const phoneOpen = modulesForFirstPaint([gallery("works", 4), exhibition("show"), gallery("more", 3)], false);
assert.deepEqual(
  phoneOpen.visible.map((module) => module.key),
  ["works", "show"]
);
assert.equal(phoneOpen.later.length, 1);

// A desktop continuation is one page of at least twelve modules, mounted whole.
// It is not three separate joins of a 3-module chapter.
{
  const page = Array.from({ length: 12 }, (_, index) => gallery(`cont-${index}`, 3));
  let mounted = 20;
  let cursor: string | null = "p1";
  const buffered = new Set<string>();
  let inflight: string | null = null;
  const fetched: string[] = [];
  const drain = () => {
    let appendedNow = 0;
    const measured = Math.max(0, mounted - 2);
    for (let step = 0; step < 8; step += 1) {
      const action = nextWalkBatchAction({
        hasDeferred: false,
        cursor,
        inflightCursor: inflight,
        readyCursor: cursor && buffered.has(cursor) ? cursor : null,
        busy: false,
        holdingForPaint: false,
        now: 5_000,
        retryAfter: 0,
        pagesAhead: 9,
        width: 1440,
        viewportHeight: 900,
        remainingBelowPx: 900 * 8,
        modulesBelow: measured + appendedNow,
        fetchCursor: inflight ? null : cursor && buffered.has(cursor) ? null : cursor,
        inflightCount: inflight ? 1 : 0,
      });
      if (action.type === "wait" || action.type === "fetch") {
        if (action.type === "fetch" && inflight !== action.cursor && !fetched.includes(action.cursor)) {
          fetched.push(action.cursor);
          inflight = action.cursor;
        }
        break;
      }
      if (!cursor || !buffered.has(cursor)) break;
      const joined = modulesMountedFromPage(page);
      assert.equal(joined.length, 12);
      mounted += joined.length;
      appendedNow += joined.length;
      buffered.delete(cursor);
      cursor = null;
    }
  };
  drain();
  assert.equal(mounted, 20);
  assert.deepEqual(fetched, []);
  mounted = 13;
  cursor = "p1";
  drain();
  assert.deepEqual(fetched, ["p1"]);
  buffered.add("p1");
  inflight = null;
  drain();
  assert.equal(mounted, 25);
}

for (const count of [2, 3, 6, 12]) {
  const page = Array.from({ length: count }, (_, index) => gallery(`desk-${count}-${index}`, 3));
  const mounted = modulesMountedFromPage(page);
  assert.equal(mounted.length, count);
  assert.equal(mounted.length, page.length);
  const joined = appendWalkModules([gallery("works", 4), exhibition("show")], mounted);
  assert.equal(joined.length, 2 + count);
  assert.deepEqual(
    joined.map((module) => module.key),
    ["works", "show", ...page.map((module) => module.key)]
  );
}

console.log("feed-walk-screen: ok");
