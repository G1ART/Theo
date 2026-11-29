import { FEED_BLOCK_MOBILE_COUNT } from "./mobileArtworkGrid";
import type { FeedModule } from "./types";

/**
 * First paint of a walk page.
 *
 * Mobile shows a 2-column artwork block (four works) and, when the
 * chapter starts with one, the exhibition block under it. The rest of
 * the chapter stays off the first screen so those images wait for scroll.
 * A single long gallery is cut to the same four works.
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
