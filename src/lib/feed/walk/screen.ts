import { FEED_BLOCK_MOBILE_COUNT } from "./mobileArtworkGrid";
import type { FeedModule } from "./types";

/**
 * First paint of a walk page.
 *
 * Mobile shows a 2-column artwork block (four works) and, when the
 * chapter starts with one, the exhibition block under it. That pair is
 * only the opening paint. `later` is the rest of the same response and
 * joins on the next frame, in full — a later scroll does not unlock
 * the next two. A single long gallery is cut to the same four works.
 */
export function splitFirstScreen(modules: readonly FeedModule[]): { visible: FeedModule[]; later: FeedModule[] } {
  if (modules.length === 0) return { visible: [], later: [] };
  const first = modules[0]!;
  if (
    modules.length === 1 &&
    (first.type === "artwork_gallery" || first.type === "curators_view" || first.type === "related_artwork") &&
    first.works.length > FEED_BLOCK_MOBILE_COUNT
  ) {
    return {
      visible: [{ ...first, works: first.works.slice(0, FEED_BLOCK_MOBILE_COUNT) }],
      later: [{ ...first, key: `${first.key}:more`, works: first.works.slice(FEED_BLOCK_MOBILE_COUNT) }],
    };
  }
  const cut = Math.min(2, modules.length);
  return { visible: modules.slice(0, cut), later: modules.slice(cut) };
}

/**
 * Modules already in the first response, past the opening paint.
 * Every one of them joins the list. This does not take the next two.
 */
export function openingContinuation(later: readonly FeedModule[]): FeedModule[] {
  return later.slice();
}

/**
 * Desktop paints the whole response. The phone still opens on the gallery
 * and the exhibition, and joins the rest of that same response next.
 */
export function modulesForFirstPaint(
  modules: readonly FeedModule[],
  desktop: boolean
): { visible: FeedModule[]; later: FeedModule[] } {
  if (desktop) return { visible: modules.slice(), later: [] };
  return splitFirstScreen(modules);
}
