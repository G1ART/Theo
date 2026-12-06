import { keepVisibleModules } from "./content";
import type { FeedModule } from "./types";

/**
 * Viewports of feed kept ready below the fold.
 * The next batch is requested this far ahead, not when the sentinel
 * enters the viewport.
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
  | { type: "fetch"; cursor: string; reuseInflight: boolean };

export function nextWalkBatchAction(input: {
  scrollY: number;
  sentinelTop: number;
  viewportHeight: number;
  hasDeferred: boolean;
  cursor: string | null;
  inflightCursor: string | null;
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
  if (input.inflightCursor && input.inflightCursor !== input.cursor) return { type: "wait" };
  return {
    type: "fetch",
    cursor: input.cursor,
    reuseInflight: input.inflightCursor === input.cursor,
  };
}

/** True only when this action should open a request that is not already in flight. */
export function startsNewWalkRequest(action: WalkBatchAction): boolean {
  return action.type === "fetch" && !action.reuseInflight;
}

export function walkCursorToRequest(cursor: string | null, inflightCursor: string | null): string | null {
  if (!cursor) return null;
  if (inflightCursor === cursor) return null;
  return cursor;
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
