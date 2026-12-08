import { keepVisibleModules } from "./content";
import type { FeedModule } from "./types";

/**
 * Mobile keeps two server pages ahead. The cursor chain still answers one
 * at a time. Desktop asks again while fewer than twelve module cards are
 * below the viewport, and mounts the response it receives whole.
 */
export const WALK_PREFETCH_PAGES = 2;
export const WALK_DESKTOP_PREFETCH_PAGES = 3;

/**
 * Desktop keeps this many feed-module cards below the viewport.
 * The next page is requested while that many are still below, and each
 * response is appended whole. Three cards is not a place to stop.
 */
export const WALK_DESKTOP_BELOW_MODULES = 12;

/**
 * Modules to have received before the first desktop layout settles.
 * A couple can sit on the opening screen. The rest are the cards below it.
 */
export const WALK_DESKTOP_INITIAL_MODULES = WALK_DESKTOP_BELOW_MODULES + 2;

/** Requests open at once. The walk cursor is a chain, so this is a ceiling. */
export const WALK_MAX_INFLIGHT = 3;

/** `lg`. Below this the phone first screen stays as it is. */
export const WALK_DESKTOP_MIN_PX = 1024;

/**
 * Minimum lead, in viewports, between the fold and the mounted end.
 * A page is attached at the end of the list. On desktop that end is kept
 * at least this far below the viewport once the tail exists.
 */
export const WALK_NEXT_BATCH_SCREENS = 2;

/**
 * Desktop sentinel wake-up, in viewports. It only asks the scroller to
 * look again. How many module cards stay mounted is
 * `WALK_DESKTOP_BELOW_MODULES`.
 */
export const WALK_DESKTOP_BELOW_SCREENS = 3;

/** A failed page can be asked again after this, without touching the pages already shown. */
export const WALK_PAGE_RETRY_MS = 1200;

/** Tail of the mounted list on a phone. Thumbs in this window start when the batch is attached. */
export const WALK_AHEAD_MODULE_COUNT = 6;

export function walkIsDesktop(width: number): boolean {
  return Number.isFinite(width) && width >= WALK_DESKTOP_MIN_PX;
}

const WALK_PHONE_UA = /Mobile|Android|iPhone|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i;
const WALK_DESKTOP_UA = /Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i;

/** A desktop browser. Phones and tablets that advertise Mobile stay on the short walk. */
export function walkDesktopUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  if (WALK_PHONE_UA.test(userAgent)) return false;
  return WALK_DESKTOP_UA.test(userAgent);
}

/**
 * Desktop walk: viewport at least 1024, or a desktop user-agent, or `desktop=1`.
 * Any one of those is enough. The phone path is the one that misses all three.
 */
export function walkDesktopSurface(input: {
  width?: number | null;
  userAgent?: string | null;
  desktop?: boolean | null;
  query?: string | null;
}): boolean {
  if (input.desktop === true) return true;
  if (typeof input.width === "number" && walkIsDesktop(input.width)) return true;
  const query = (input.query ?? "").trim().toLowerCase();
  if (query === "1" || query === "desktop" || query === "true") return true;
  return walkDesktopUserAgent(input.userAgent);
}

function viewportPx(viewportHeight: number | undefined): number {
  return Number.isFinite(viewportHeight) && (viewportHeight ?? 0) > 0 ? (viewportHeight as number) : 800;
}

export function walkNextBatchLeadPx(viewportHeight: number): number {
  return Math.round(viewportPx(viewportHeight) * WALK_NEXT_BATCH_SCREENS);
}

/** Sentinel lead. Desktop wakes three screens down; a phone stays at two. The module-card buffer is separate. */
export function walkBelowTargetPx(viewportHeight: number, width: number): number {
  const screens = walkIsDesktop(width) ? WALK_DESKTOP_BELOW_SCREENS : WALK_NEXT_BATCH_SCREENS;
  return Math.round(viewportPx(viewportHeight) * screens);
}

/**
 * The new page starts this far below the viewport, so the join is off-screen.
 * A shorter tail is the opening fill: the whole page still mounts.
 */
export function pageAttachOffscreen(gapPx: number, viewportHeight: number): boolean {
  return gapPx >= walkNextBatchLeadPx(viewportHeight);
}

/** Grow the observer downward. The top edge stays, so scrolling back does not fetch. */
export function walkSentinelRootMargin(viewportHeight: number, width = 0): string {
  const lead = walkIsDesktop(width)
    ? walkBelowTargetPx(viewportHeight, width)
    : walkNextBatchLeadPx(viewportHeight);
  return `0px 0px ${lead}px 0px`;
}

/**
 * Pages that still start more than two screens below the fold.
 * A page already inside that lead does not count, so the next one opens
 * while the reader still has the lead plus the pages beyond it.
 * A marker that has not been laid out yet was attached under the list,
 * so it still counts.
 */
export function pagesStillBelowFold(input: {
  markerTops: readonly (number | null)[];
  viewportHeight: number;
}): number {
  const height = Number.isFinite(input.viewportHeight) && input.viewportHeight > 0 ? input.viewportHeight : 800;
  const line = height + walkNextBatchLeadPx(height);
  let ahead = 0;
  for (const top of input.markerTops) {
    if (top == null || top > line) ahead += 1;
  }
  return ahead;
}

/** Mounted-below + received-not-mounted + the request already open. */
export function walkPagesAhead(mountedBelowFold: number, ready: number, inflight: number): number {
  return Math.max(0, mountedBelowFold) + Math.max(0, ready) + Math.max(0, inflight);
}

export function walkPrefetchLimit(width: number): number {
  return walkIsDesktop(width) ? WALK_DESKTOP_PREFETCH_PAGES : WALK_PREFETCH_PAGES;
}

/** True when the desktop tail has fewer module cards than the buffer. Unknown still needs a page. */
export function desktopModuleBufferShort(modulesBelow: number | null | undefined): boolean {
  return modulesBelow == null || !Number.isFinite(modulesBelow) || modulesBelow < WALK_DESKTOP_BELOW_MODULES;
}

export function shouldPrefetchWalkPage(pagesAhead: number, width = 0): boolean {
  return pagesAhead < walkPrefetchLimit(width);
}

export type WalkBatchAction =
  | { type: "wait" }
  | { type: "append-deferred" }
  | { type: "append-ready" }
  | { type: "fetch"; cursor: string };

export type WalkBatchInput = {
  hasDeferred: boolean;
  cursor: string | null;
  inflightCursor: string | null;
  readyCursor: string | null;
  busy: boolean;
  holdingForPaint: boolean;
  now: number;
  retryAfter: number;
  pagesAhead: number;
  /** Viewport width. Desktop behavior starts at 1024. Omitted means the phone path. */
  width?: number;
  viewportHeight?: number;
  /** Pixels from the viewport bottom to the mounted end. Null means not measured yet. */
  remainingBelowPx?: number | null;
  inflightCount?: number;
  /** Next cursor that is not already received. Null means there is nothing to ask for. */
  fetchCursor?: string | null;
  /**
   * Module cards whose top is still below the viewport, plus cards appended
   * in this same turn that are not in the layout yet. Desktop only.
   */
  modulesBelow?: number | null;
};

/**
 * Phone path. Join everything already received, then open another server
 * page only while fewer than two sit ahead of the fold.
 * A step never reveals a pair and waits.
 */
function nextPhoneWalkBatchAction(input: WalkBatchInput): WalkBatchAction {
  if (input.holdingForPaint || input.busy) return { type: "wait" };
  if (input.hasDeferred) return { type: "append-deferred" };
  if (input.cursor && input.readyCursor === input.cursor) return { type: "append-ready" };
  if (input.now < input.retryAfter) return { type: "wait" };
  if (!shouldPrefetchWalkPage(input.pagesAhead)) return { type: "wait" };
  if (input.inflightCursor) return { type: "wait" };
  const cursor = walkCursorToRequest(input.cursor, null, input.readyCursor);
  if (!cursor) return { type: "wait" };
  return { type: "fetch", cursor };
}

/**
 * Desktop path.
 *
 * Pages already in hand are mounted whole. Another page is opened while
 * fewer than `WALK_DESKTOP_BELOW_MODULES` cards sit below the viewport.
 * A full pixel gap or three pages already counted do not close that request.
 */
function nextDesktopWalkBatchAction(input: WalkBatchInput): WalkBatchAction {
  if (input.holdingForPaint || input.busy) return { type: "wait" };
  if (input.hasDeferred) return { type: "append-deferred" };
  if (input.cursor && input.readyCursor === input.cursor) return { type: "append-ready" };
  if (input.now < input.retryAfter) return { type: "wait" };

  if (!desktopModuleBufferShort(input.modulesBelow)) return { type: "wait" };
  const inflightCount = input.inflightCount ?? (input.inflightCursor ? 1 : 0);
  if (inflightCount >= WALK_MAX_INFLIGHT) return { type: "wait" };
  if (input.inflightCursor) return { type: "wait" };

  const cursor =
    input.fetchCursor !== undefined
      ? input.fetchCursor
      : walkCursorToRequest(input.cursor, null, input.readyCursor);
  if (!cursor) return { type: "wait" };
  return { type: "fetch", cursor };
}

export function nextWalkBatchAction(input: WalkBatchInput): WalkBatchAction {
  if (walkIsDesktop(input.width ?? 0)) return nextDesktopWalkBatchAction(input);
  return nextPhoneWalkBatchAction(input);
}

/** True only when this action should open a request that is not already in flight. */
export function startsNewWalkRequest(action: WalkBatchAction): boolean {
  return action.type === "fetch";
}

export function walkCursorToRequest(
  cursor: string | null,
  inflightCursor: string | null,
  readyCursor: string | null = null,
): string | null {
  if (!cursor) return null;
  if (inflightCursor === cursor) return null;
  if (readyCursor === cursor) return null;
  return cursor;
}

/**
 * After a page arrives, open the one after it only while that page is
 * still the next to mount and two pages are not already ahead.
 * A page that arrived early does not pull a third.
 */
export function walkFollowupCursor(input: {
  requestedCursor: string;
  nextCursor: string | null;
  mountCursor: string | null;
  inflightCursor: string | null;
  readyCursor: string | null;
  pagesAhead: number;
  width?: number;
}): string | null {
  if (input.requestedCursor !== input.mountCursor) return null;
  if (!shouldPrefetchWalkPage(input.pagesAhead, input.width ?? 0)) return null;
  return walkCursorToRequest(input.nextCursor, input.inflightCursor, input.readyCursor);
}

/**
 * The page that was just mounted already has a follower. Request that
 * follower when it is not in hand, or the one after it when it is,
 * until two pages sit ahead of the fold.
 */
export function walkCursorAfterAttach(input: {
  nextCursor: string | null;
  inflightCursor: string | null;
  readyCursor: string | null;
  bufferedNextCursor: string | null;
  pagesAhead: number;
  width?: number;
}): string | null {
  if (!shouldPrefetchWalkPage(input.pagesAhead, input.width ?? 0)) return null;
  const immediate = walkCursorToRequest(input.nextCursor, input.inflightCursor, input.readyCursor);
  if (immediate) return immediate;
  if (!input.nextCursor || input.readyCursor !== input.nextCursor) return null;
  return walkCursorToRequest(input.bufferedNextCursor, input.inflightCursor, null);
}

/**
 * The walk does not insert "loading the next room" into the scroll.
 * A page already received, a scroll back across mounted modules, and a
 * slow end all stay quiet. The end sentinel is a fixed spacer.
 */
export function walkLoadingCopyVisible(input: {
  feedVisible: boolean;
  nextRoomReady: boolean;
  sentinelTop: number;
  viewportHeight: number;
}): boolean {
  if (!input.feedVisible) return false;
  if (input.nextRoomReady) return false;
  const height = Number.isFinite(input.viewportHeight) && input.viewportHeight > 0 ? input.viewportHeight : 800;
  if (input.sentinelTop > height) return false;
  return false;
}

/**
 * A received page joins the list whole. There is no branch that publishes
 * only the next two or three modules.
 */
export function modulesMountedFromPage<T>(modules: readonly T[]): T[] {
  return modules.slice();
}

/** Keep the modules already on screen and add unseen ones after them. */
export function appendWalkModules(prev: readonly FeedModule[], next: readonly FeedModule[]): FeedModule[] {
  const seen = new Set(prev.map((module) => module.key));
  const extra = keepVisibleModules(next).filter((module) => !seen.has(module.key));
  if (extra.length === 0) return prev as FeedModule[];
  return [...prev, ...extra];
}

export function walkModuleImageWarm(index: number, count: number, width = 0): boolean {
  if (count <= 0 || index < 0 || index >= count) return false;
  // A desktop row is three cards. Warm every mounted module so that row is
  // already decoded while it is still below the viewport. A phone keeps the
  // short tail so the first screen does not pull the whole chapter's images.
  if (walkIsDesktop(width)) return true;
  return index >= count - WALK_AHEAD_MODULE_COUNT;
}
