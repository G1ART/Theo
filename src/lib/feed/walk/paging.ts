import { keepVisibleModules } from "./content";
import type { FeedModule } from "./types";

/**
 * Server pages kept fetched beyond the fold.
 * The page after a single buffered one is opened too. A third stays closed.
 */
export const WALK_PREFETCH_PAGES = 2;

/**
 * Minimum lead, in viewports, between the fold and the mounted end.
 * Received modules are mounted past this lead instead of waiting there.
 */
export const WALK_NEXT_BATCH_SCREENS = 2;

/** A failed page can be asked again after this, without touching the pages already shown. */
export const WALK_PAGE_RETRY_MS = 1200;

/** Tail of the mounted list. Thumbs in this window start when the batch is attached. */
export const WALK_AHEAD_MODULE_COUNT = 6;

export function walkNextBatchLeadPx(viewportHeight: number): number {
  const height = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;
  return Math.round(height * WALK_NEXT_BATCH_SCREENS);
}

/** Grow the observer downward. The top edge stays, so scrolling back does not fetch. */
export function walkSentinelRootMargin(viewportHeight: number): string {
  return `0px 0px ${walkNextBatchLeadPx(viewportHeight)}px 0px`;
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

export function shouldPrefetchWalkPage(pagesAhead: number): boolean {
  return pagesAhead < WALK_PREFETCH_PAGES;
}

export type WalkBatchAction =
  | { type: "wait" }
  | { type: "append-deferred" }
  | { type: "append-ready" }
  | { type: "fetch"; cursor: string };

/**
 * Join everything already received, then open another server page only
 * while fewer than two sit ahead of the fold.
 *
 * Scroll position is not an input. A step never reveals a pair and waits.
 */
export function nextWalkBatchAction(input: {
  hasDeferred: boolean;
  cursor: string | null;
  inflightCursor: string | null;
  readyCursor: string | null;
  busy: boolean;
  holdingForPaint: boolean;
  now: number;
  retryAfter: number;
  pagesAhead: number;
}): WalkBatchAction {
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
}): string | null {
  if (input.requestedCursor !== input.mountCursor) return null;
  if (!shouldPrefetchWalkPage(input.pagesAhead)) return null;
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
}): string | null {
  if (!shouldPrefetchWalkPage(input.pagesAhead)) return null;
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

/** Keep the modules already on screen and add unseen ones after them. */
export function appendWalkModules(prev: readonly FeedModule[], next: readonly FeedModule[]): FeedModule[] {
  const seen = new Set(prev.map((module) => module.key));
  const extra = keepVisibleModules(next).filter((module) => !seen.has(module.key));
  if (extra.length === 0) return prev as FeedModule[];
  return [...prev, ...extra];
}

export function walkModuleImageWarm(index: number, count: number): boolean {
  if (count <= 0 || index < 0 || index >= count) return false;
  return index >= count - WALK_AHEAD_MODULE_COUNT;
}
