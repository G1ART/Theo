import { keepVisibleModules } from "./content";
import type { FeedModule } from "./types";

/**
 * Viewports of feed kept mounted ahead of the fold.
 * A room that is already received is attached this far before the end.
 * The request starts when that room's cursor is known, so the attach
 * does not wait on the network and does not announce a load.
 */
export const WALK_NEXT_BATCH_SCREENS = 2;

/**
 * The opening paint stays the first screen when that screen already
 * overflows. Two viewports of lead would otherwise include the sentinel
 * immediately. If the end is already on screen, there is nothing to
 * scroll, so the next batch still attaches.
 */
export const WALK_OPENING_SCROLL_PX = 12;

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

export function shouldAttachNextWalkBatch(input: {
  scrollY: number;
  sentinelTop: number;
  viewportHeight: number;
  hasDeferred: boolean;
  hasCursor: boolean;
  busy: boolean;
}): boolean {
  if (input.busy) return false;
  if (!input.hasDeferred && !input.hasCursor) return false;
  const height = Number.isFinite(input.viewportHeight) && input.viewportHeight > 0 ? input.viewportHeight : 800;
  const endIsOnScreen = input.sentinelTop <= height;
  if (!endIsOnScreen && input.scrollY < WALK_OPENING_SCROLL_PX) return false;
  return input.sentinelTop <= height + walkNextBatchLeadPx(height);
}

export type WalkBatchAction =
  | { type: "wait" }
  | { type: "append-deferred" }
  | { type: "append-ready" }
  | { type: "fetch"; cursor: string };

export function nextWalkBatchAction(input: {
  scrollY: number;
  sentinelTop: number;
  viewportHeight: number;
  hasDeferred: boolean;
  cursor: string | null;
  inflightCursor: string | null;
  /** Cursor whose page is already received and waiting to be attached. */
  readyCursor: string | null;
  busy: boolean;
  holdingForPaint: boolean;
  now: number;
  retryAfter: number;
}): WalkBatchAction {
  if (input.holdingForPaint || input.busy) return { type: "wait" };
  if (input.now < input.retryAfter) return { type: "wait" };
  if (
    !shouldAttachNextWalkBatch({
      scrollY: input.scrollY,
      sentinelTop: input.sentinelTop,
      viewportHeight: input.viewportHeight,
      hasDeferred: input.hasDeferred,
      hasCursor: Boolean(input.cursor),
      busy: false,
    })
  ) {
    return { type: "wait" };
  }
  if (input.hasDeferred) return { type: "append-deferred" };
  if (!input.cursor) return { type: "wait" };
  if (input.readyCursor === input.cursor) return { type: "append-ready" };
  // The room is already on the way. Scrolling must not open another request
  // or a loading line; the arrival attaches it.
  if (input.inflightCursor) return { type: "wait" };
  return { type: "fetch", cursor: input.cursor };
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
 * After a room arrives, open the one after it only while this room is
 * still the next to mount. A room that arrived early does not pull a third.
 */
export function walkFollowupCursor(input: {
  requestedCursor: string;
  nextCursor: string | null;
  mountCursor: string | null;
  inflightCursor: string | null;
  readyCursor: string | null;
}): string | null {
  if (input.requestedCursor !== input.mountCursor) return null;
  return walkCursorToRequest(input.nextCursor, input.inflightCursor, input.readyCursor);
}

/**
 * The room that was just mounted already has a follower. Request that
 * follower when it is not in hand, or the one after it when it is.
 */
export function walkCursorAfterAttach(input: {
  nextCursor: string | null;
  inflightCursor: string | null;
  readyCursor: string | null;
  bufferedNextCursor: string | null;
}): string | null {
  const immediate = walkCursorToRequest(input.nextCursor, input.inflightCursor, input.readyCursor);
  if (immediate) return immediate;
  if (!input.nextCursor || input.readyCursor !== input.nextCursor) return null;
  return walkCursorToRequest(input.bufferedNextCursor, input.inflightCursor, null);
}

/**
 * The walk does not insert "loading the next room" into the scroll.
 * A room already received, a scroll back across mounted modules, and a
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
