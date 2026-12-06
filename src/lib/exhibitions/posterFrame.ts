/** Longest edge of the desktop exhibition poster slot. The old square was this size. */
export const EXHIBITION_POSTER_SLOT_PX = 200;

export type FittedPosterBox = {
  width: number;
  height: number;
  /** The file's own ratio, so the frame is not a square matte. */
  aspectRatio: string;
};

/**
 * Largest box inside the slot that matches the file.
 * Portrait posters keep the slot height and only their own width.
 * Wider views keep the slot width and are not stretched tall.
 * Unknown sizes return null so nothing reserves a wide empty frame.
 */
export function fittedPosterSize(
  naturalWidth: number,
  naturalHeight: number,
  slot = EXHIBITION_POSTER_SLOT_PX
): FittedPosterBox | null {
  if (
    !(naturalWidth > 0) ||
    !(naturalHeight > 0) ||
    !(slot > 0) ||
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    !Number.isFinite(slot)
  ) {
    return null;
  }
  const scale = Math.min(slot / naturalWidth, slot / naturalHeight);
  return {
    width: naturalWidth * scale,
    height: naturalHeight * scale,
    aspectRatio: `${naturalWidth} / ${naturalHeight}`,
  };
}
